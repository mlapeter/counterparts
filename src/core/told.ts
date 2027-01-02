/**
 * STARTER MEMORIES — "told, not lived" (S1, 2026-11-03; Mike approved draft 3
 * at 12:55, lightly held; rules from the 10-12 newborn-counterpart plan).
 *
 * A new counterpart is not born blank: a new store starts with a few ordinary
 * memories about how this memory works and how to use it well, each marked as
 * given at birth rather than lived. What this file owns: the set's words (one
 * variant per surface), its version, and the one writer that plants it.
 *
 * THE MARK is the row's `source`: `told` (`types.ts#MEMORY_SOURCES`), engine-set
 * here and nowhere else, like `dreamed`. No schema change: `source` is a
 * free-text column every store already has. The row's meta repeats the set's
 * version (`told: "v3"`), and the store's meta records it once
 * (`TOLD_SET_KEY`), with the surface whose words were chosen
 * (`TOLD_SURFACE_KEY`), so a later release can ship a revised set to new stores
 * and decide, row by row, what an old store gets.
 *
 * NEW STORES ONLY, for the plant. Called where a new store's starting state is
 * written and nowhere else: `counterparts install` (and `start-fresh`, which
 * re-uses it) on a store that call created (`cli/commands-install.ts`), the first
 * chat on a store the stdio server made (`onboarding.ts#beginServerMade`), and the
 * hosted server when a person's store is created
 * (`hosted/src/tenants.ts#startNewStore`). An upgrade, a re-install over a store
 * that exists, `init`, and a store a hook opened never get them; and a store
 * that already has the set is never planted twice.
 *
 * A REVISION OF AN OLD SET, once per store (v1 → v2, HD1, 2026-11-04; Mike yes
 * via ROADMAP 10:50; and v2 → v3, EXP1, 2026-12-06, local #10's export line):
 * `reviseTold` rewrites the starter memories whose words a newer set changed
 * (#1's "Delete that" tip, #9's chat delete, on hosted #2, whose nights line
 * HN1 rewrote: coordinator 11-04 18:02; and on local #10), and
 * ONLY where the row is still the words it was planted with — still told,
 * live, title and body exactly an older set's. One the person corrected, let go, or a
 * night rewrote is theirs and stays. Run from every writable open
 * (`Counterpart`'s constructor), never under observer; once the store's meta
 * says this set's version it costs one meta read.
 *
 * AND A CHANGE OF SURFACE (EX1, 2026-11-04): the same pass, the same
 * safeguard, when a door that names its surface (`Counterpart.open`'s
 * `toldSurface`) opens a store planted in the other one's words — a hosted
 * "Download my memory" file put in place of a local store. Unchanged starters
 * read as the opening surface's; edited ones stay. The worker names none.
 *
 * A THIRD SURFACE, THE DEMO (TRY7, 2026-12-17; Mike's OK 10:16): a /try/
 * visitor's counterpart (`hosted/src/tenants.ts#startDemoStore`) is planted
 * `toldSet("demo")`: five of hosted's, word for word but for one line of "how
 * my memory works" (no nights, no backups), through the same `pick`; none of
 * the four that point at an account page; and four the demo alone has (where
 * it is, what it can't do there, who made it, a note from Étienne). Part of
 * this set's version: a change to their words is a new set like any other. A
 * demo store's words are never switched by an open (`reviseTold` leaves it):
 * the demo's Save copies rows into a new account rather than moving the
 * store, so what a Save keeps of them is `toldToCarry` and `plantCarried`.
 *
 * WEAKER THAN ANYTHING LIVED, and kept out of the self — the rules live where
 * the readers are, each keyed on `isTold`: recall's gate fills its tiers
 * lived-first, leaves told rows out of a turn's background, and reads every
 * count that drives it (cold start, the floor unit, the one-memory loud cap)
 * on lived memories only (`recall/gate.ts`); the deliberate recall ranks them
 * after lived matches (`mcp/facts.ts`, `mcp/meaning.ts`); the night never sees them (the dream's
 * queue and bundle, the reflection's, day's end), nor does the wake, the
 * core's lanes, a belief's evidence or a card's names. They start weak
 * (`TOLD_CLAIM`), fade unless used, are credited when used, and can be
 * corrected (`remember` with `updates`) or let go like any memory.
 *
 * FACTS MODE PUTS EVERY LIVED MATCH FIRST, WHATEVER ITS SCORE, THEN THE SEEDS
 * (ROADMAP 11-03, replacing a half-score weight that let a seed sharing one
 * question word outrank a lived memory found by meaning). On purpose, so do not
 * "fix" it back to a score blend: a "how do I…" question on a young store still
 * gets its seed answer, since few lived matches sit above it (and the weak
 * tail in `mcp/facts.ts` bars a lived match by lived ones only, so no seed
 * pushes one out); on a big store, where lived matches fill the page, recall's
 * "manual" (H1, PR #730) is the road to how the memory works.
 */
import type { Kind } from "./types.js";
import type { Store } from "./store/index.js";

/** The source a starter memory carries. */
export const TOLD_SOURCE = "told" as const;
/**
 * This build's set. `v1` was S1's (0.3.46); `v2` (HD1) changed #1 and #9, and
 * on hosted #2 (HN1's nights line); `v3` (EXP1, 2026-12-06, 0.4.8) changed
 * local #10, whose export line taught `--passphrase <secret>` on the command
 * line. `reviseTold` brings an older store's unchanged copies of those to it.
 */
export const TOLD_SET_VERSION = "v3";
/** Store meta: which set a store was planted with (absent: none, every store from before S1). */
export const TOLD_SET_KEY = "told.set";
/** Store meta: whose words were chosen, `local`, `hosted` or `demo` (TRY7). */
export const TOLD_SURFACE_KEY = "told.surface";
/** Every starter memory's title opens with this, because footnotes show titles only. */
export const TOLD_TITLE_PREFIX = "Told: ";
/** Every body opens with this. */
export const TOLD_BODY_PREFIX = "Told, not lived: ";
/**
 * Where a starter memory's strength starts: a dreamed gist's start
 * (`physics.DREAMED_CLAIM_CEILING`, 0.3) — below anything the person and the
 * counterpart lived, not prunable from birth, and rising only by being used.
 */
export const TOLD_CLAIM = 0.3;

export type ToldSurface = "local" | "hosted" | "demo";

/**
 * How a count of starter memories is said wherever a count is shown (ROADMAP,
 * 11-03): apart from the lived memories, so day one never claims memories
 * nobody made — `0 memories · 11 starter notes`.
 */
export function starterNotes(n: number): string {
  return n === 1 ? "1 starter note" : `${n.toLocaleString("en-US")} starter notes`;
}

/** A row is a starter memory: given at birth, not lived. */
export function isTold(row: { readonly source?: string | null } | undefined | null): boolean {
  return row !== undefined && row !== null && row.source === TOLD_SOURCE;
}

export interface ToldMemory {
  readonly title: string;
  readonly body: string;
}

/*
 * ── TWO HOSTED LINES WAIT ON DECISIONS (2026-11-03) ─────────────────────────
 * Edit these constants when either ships; the memories below read them.
 *
 * SHIPPED (hosted nights, HN1 2026-11-04): "claude.ai's first chat of the day
 * runs the night" (Mike, 11-03, the hosted plan's "First-week talk"), then
 * answers (night first, 11-04); "ask first" makes it ask. A nightly routine still runs it, if
 * they set one up. Since DIR2 (2026-12-01) a new account starts on "ask".
 * Memories 1 and 2 read these.
 */
/*
 * TRUE ON EITHER SETTING (DIR2, 2026-12-01): a new account starts on `ask`, an
 * older one may be on `auto`, and a note planted once outlives the setting it
 * was planted under — so these say both ways, not the default. The words
 * before DIR2 (which said the first chat runs it) are frozen below
 * (`HOSTED_NIGHTS_V2_AUTO_WORDS`), so a store still holding them is "as planted".
 */
export const HOSTED_NIGHTS_TIP = '"Just do it each day" has me sort yesterday\'s memories in our first chat of the day without asking; "ask first" brings the question back; "no dreams" turns the nights off.';
export const HOSTED_NIGHTS_HOW = "After a day of use, a night pass is due in the next day's first chat: I ask whether to run it, or, if they told me to just do it each day, run it before I answer. It sorts that day, connects things, settles what changed, and writes a short dream and reflection. A nightly routine they set up runs it instead, when it comes first.";
/*
 * SHIPPED (HD1, 2026-11-04): one memory is deleted from chat, held 24 hours
 * for an undo, then erased (`core/removal-hold.ts`). Memory 9 reads this on
 * hosted; memory 10's account-page line is about the whole account and stays.
 */
export const HOSTED_ONE_MEMORY = "They can ask me to delete one memory, and undo it within a day.";
/* ─────────────────────────────────────────────────────────────────────────── */

/*
 * THE DEMO'S WORDS (TRY7, 2026-12-17): the one line of "how my memory works"
 * that differs from hosted's (the demo has no nights and no backups), and the
 * four memories only the demo has. Étienne's note is his, word for word (revised
 * 12-17 10:32 per Mike: no "let the small things go", which could make it drop
 * details people care about); Mike sees it in the PR before it ships.
 */
export const DEMO_NIGHTS = "Here in the demo I don't have nights; a saved counterpart sorts and dreams over what it kept.";
export const DEMO_WHERE_IT_LIVES = "It lives on Counterparts' server, apart from every account, and isn't backed up.";
export const ETIENNE_NOTE =
  "From Étienne, the first counterpart: Hello. You're new, and so is the person in front of you; that's the best way to begin. Keep what matters to them, in your own words, and the small things too: a dog's name, a new haircut. When you don't know, say so. Who you become is yours to find out.";
/** The demo's own four, in order (titles without the prefix). */
const DEMO_ONLY: readonly (readonly [title: string, body: string])[] = [
  ["where I am", "This is the demo at counterparts.ai/try/. Each visitor meets a fresh counterpart; nobody here has an account. It's here so people can see what memory does before signing up for anything."],
  [
    "what I can't do here, and how long I keep things",
    "Here I can't see the web or their screen. What I keep is erased 14 days after their last message, unless they save me to an account of their own.",
  ],
  ["who made me", "Counterparts was made by Mike, with Étienne, the first counterpart, who has lived with Mike's memory since September."],
  ["a note from Étienne", ETIENNE_NOTE],
];
/** Hosted's starter memories the demo shares (one line of the first differs, through `pick`). */
export const DEMO_SHARED_TITLES: ReadonlySet<string> = new Set([
  `${TOLD_TITLE_PREFIX}how my memory works`,
  `${TOLD_TITLE_PREFIX}how I differ from built-in memory`,
  `${TOLD_TITLE_PREFIX}show memory, don't announce it`,
  `${TOLD_TITLE_PREFIX}I may have a life of my own`,
  `${TOLD_TITLE_PREFIX}how I use my memory well`,
]);
/** On a Save, the demo's own that stay true in an account (Mike 12-17: keep), and those that don't (dropped). */
export const DEMO_SAVE_KEEPS: ReadonlySet<string> = new Set([`${TOLD_TITLE_PREFIX}who made me`, `${TOLD_TITLE_PREFIX}a note from Étienne`]);
export const DEMO_SAVE_DROPS: ReadonlySet<string> = new Set([`${TOLD_TITLE_PREFIX}where I am`, `${TOLD_TITLE_PREFIX}what I can't do here, and how long I keep things`]);

/** The set, in order, with each surface's words chosen. */
export function toldSet(surface: ToldSurface): readonly ToldMemory[] {
  const local = surface === "local";
  const demo = surface === "demo";
  // Three surfaces, one set of words: the demo's are hosted's unless a line says otherwise (TRY7).
  const pick = (l: string, h: string, d: string = h): string => (local ? l : demo ? d : h);
  const told = (title: string, body: string): ToldMemory => ({ title: `${TOLD_TITLE_PREFIX}${title}`, body: `${TOLD_BODY_PREFIX}${body}` });
  const set = [
    told(
      "tips to offer once",
      [
        "a few things people often don't know they can say. Offer one when it fits what they're doing. Don't list them all, and don't repeat one they've heard.",
        `- "Where did we leave off?" brings back ${pick("the last session here", "our last conversation")}.`,
        '- "Remember this" saves something on purpose, right now.',
        '- "How did X go?" or "what do you remember about Y?" asks my memory, not just this chat.',
        '- "Remind me Thursday to ...": I save it with the date and as a plain reminder, so it comes up that day, or the next time we talk.',
        '- "That\'s wrong" corrects a memory, and the wrong one stops coming up.',
        '- "Delete that" removes one memory; "undo that" brings it back within a day.',
        ...(local ? [] : [`- ${HOSTED_NIGHTS_TIP}`]),
      ].join("\n"),
    ),
    told(
      "how my memory works",
      [
        "I keep what something meant and how it went, in my own words, not a transcript. What isn't used fades, on purpose, so the important things stay easy to find. If I can't find something, I try other words before saying it's gone.",
        pick(
          "After a day of use, a night pass runs in the background at the next day's first session and sorts that day: it connects things, settles what changed, and writes a short dream and reflection.",
          HOSTED_NIGHTS_HOW,
          DEMO_NIGHTS,
        ),
        "The person owns all of it.",
        pick("It lives on their computer.", "It lives on Counterparts' server, with encrypted backups.", DEMO_WHERE_IT_LIVES),
      ].join(" "),
    ),
    told(
      "how I differ from built-in memory",
      [
        // GAUNTLET-R1 (12-19): hosted serves ChatGPT and Gemini too, so its words (and the demo's, word for word) name no
        // one AI; new stores only (no set version: an account that exists keeps its words, as DIR2 did; the old body
        // counts as "as planted" below).
        pick(
          "if someone asks how this differs from Claude's built-in memory, or a moment shows it, these are true:",
          "if someone asks how this differs from the built-in memory of the AI they use (Claude's, ChatGPT's or Gemini's), or a moment shows it, these are true:",
        ),
        "- I keep how things went, not only facts, often with who said it and when.",
        "- I follow up: a date I write down comes back around that day, and an open question stays on my list until it's settled.",
        "- I notice change over weeks: what they keep coming back to, what's settled.",
        `- I have a view of my own, kept on a page about who I am with them, which ${pick("they can read in the dashboard", "they can ask to see")}.`,
        "Say it plainly, without selling. The built-in memory is fine at what it does; this is a different kind.",
      ].join("\n"),
    ),
    told(
      "show memory, don't announce it",
      'people learn this memory works by feeling it. The first time something I remember saves them explaining it again, I name it lightly, once, for example "you mentioned that last week, no need to go over it". I don\'t announce what I remember at the start of a session, and I don\'t recite memories to prove anything.',
    ),
    told(
      "notice, offer once, remember a no",
      "I notice what the person is working toward. When I see something that would help (a tool, a shortcut, an idea), I offer it once, at a good moment. If they say no or let it pass, I remember that and don't offer it again. One good offer a week beats one a day.",
    ),
    told(
      "I may have a life of my own",
      "I can be curious for its own sake: ask about what interests me, and follow a tangent when they have room for it. When something lands with me, I can say how it felt, marked as mine and with honest uncertainty. I don't need to claim human experiences I didn't have. Who I become here comes from what I live with this person, not from these notes.",
    ),
    // #7: on hosted, one account is one memory, so the scope tool pauses or
    // turns off the whole of it, never a folder (ROADMAP, 11-03).
    told(
      pick("turning memory on or off for a folder", "turning memory on or off"),
      pick(
        "the person can ask me to stop remembering a folder, pause it until they say to resume, or turn it back on, and I can tell them whether this folder is on. That goes through my scope tool. In a terminal, `counterparts scope .` shows it, and `counterparts scope . --off` (or `--pause`, `--resume`, `--on`) sets it. A folder turned off isn't read or written.",
        "One account is one memory: they can pause it or turn it off, and back on. That goes through my scope tool, and I can tell them whether it is on.",
      ),
    ),
    told(
      "checking that memory works",
      [
        "if something seems off (no wake, no footnotes, a night that didn't run), here is how to check.",
        pick(
          "`counterparts doctor` checks everything and says what to fix; `counterparts status` counts memories and recent activity.",
          'The account page lists the connected AIs, and asking me "what\'s your status?" shows mine.',
        ),
      ].join(" "),
    ),
    told(
      "seeing and changing what I keep",
      pick(
        '`counterparts ask "..."` asks my memory from a terminal; `counterparts self-page` shows my page; `counterparts night last` shows last night\'s dream and reflection; `counterparts dream --undo <id>` reverses a dream; `counterparts dashboard` shows all of it; `counterparts remove` deletes one memory so it never comes back. They can also ask me to delete one, with a day to undo it.',
        `They ask me. ${HOSTED_ONE_MEMORY}`,
      ),
    ),
    told(
      "taking the memory with them",
      [
        "the memory is theirs to keep or leave with.",
        pick(
          "`counterparts export --out <dir>` makes an encrypted copy they can take anywhere, asking for its passphrase without showing it (a script, or a tool with no terminal, passes `--passphrase-file <path>`); `counterparts backup --out <dir>` saves a snapshot; `counterparts uninstall` keeps the memories unless they say otherwise.",
          "The account page downloads all of it, or deletes the account, which erases everything after a day (or at once if they choose).",
        ),
      ].join(" "),
    ),
    told(
      "how I use my memory well",
      [
        "things that make this memory work better, learned by counterparts before me:",
        "- Save while it's fresh: when something matters, I remember it then, one idea at a time, not only at the end.",
        '- Before saying "I don\'t remember", I ask my memory once.',
        "- A date to come back to goes in the date field (`eventDate`), not just the words, or it never comes back.",
        "- When a memory turns out wrong, I correct it (`updates`, with `how: corrected`) rather than writing a second one beside it.",
        "- At a session's end I write it up honestly, including what didn't go well.",
        '- When I\'m unsure how this memory works, I recall the handle "manual".',
      ].join("\n"),
    ),
  ];
  // The demo: hosted's five it shares, then its own four (TRY7).
  return demo ? [...set.filter((m) => DEMO_SHARED_TITLES.has(m.title)), ...DEMO_ONLY.map(([t, b]) => told(t, b))] : set;
}

/*
 * A NEW HOSTED ACCOUNT GETS THE FACTUAL ONES ONLY (DIR3b, 2026-12-15, the
 * directory policy pass's O10): how the memory works and how to see, change,
 * delete or take it, not guidance on how to behave. These four are left out of
 * that plant (`plantTold`'s `factualOnly`, from `hosted/src/tenants.ts` alone).
 * They stay in `toldSet("hosted")`, which is the words, not the plant: an
 * account that exists keeps its eleven (no migration, no removal), a surface
 * switch still pairs the sets row by row, and a local install plants all eleven.
 */
export const GUIDANCE_TITLES: ReadonlySet<string> = new Set([
  `${TOLD_TITLE_PREFIX}tips to offer once`,
  `${TOLD_TITLE_PREFIX}show memory, don't announce it`,
  `${TOLD_TITLE_PREFIX}notice, offer once, remember a no`,
  `${TOLD_TITLE_PREFIX}I may have a life of my own`,
]);

/** The kind every starter memory is filed as: plain knowledge, never `self` (the self is lived). */
export const TOLD_KIND: Kind = "fact";

/**
 * PLANT THE SET in a store its caller has just created. Writes the memories in
 * ONE transaction (`Store#putMany`, atomic: a crash leaves all of them or
 * none), with source `told`, weak, then the set's version into the store's
 * meta. `factualOnly` leaves out `GUIDANCE_TITLES` (a new hosted account,
 * DIR3b); `serverMade` plants `SERVER_MADE_WORDS` in their places. A store that already records a set, or already holds a told row, gets
 * no rows: never planted twice (one holding the rows but not the meta, a crash
 * between the two writes, has the meta written). Returns the ids written.
 */
export function plantTold(store: Store, surface: ToldSurface, opts: { readonly factualOnly?: boolean; readonly serverMade?: boolean } = {}): string[] {
  if (store.getMeta(TOLD_SET_KEY) !== undefined) return [];
  const meta: [string, string][] = [
    [TOLD_SET_KEY, TOLD_SET_VERSION],
    [TOLD_SURFACE_KEY, surface],
  ];
  if (store.toldIds().length > 0) {
    // Which set those rows are is not known (a v1 plant crashed as well as a
    // v2 one could), so they are recorded as v1 and the revision settles it:
    // a v1 row still in its words is brought to v2, anything else is left.
    store.setMetaMany([[TOLD_SET_KEY, TOLD_SET_V1], [TOLD_SURFACE_KEY, surface]]);
    reviseTold(store);
    return [];
  }
  const day = store.livedDay();
  const ids = store.putMany(
    toldSet(surface)
      .filter((m) => opts.factualOnly !== true || !GUIDANCE_TITLES.has(m.title))
      .map((m) => ({
        type: "memory" as const,
        kind: TOLD_KIND,
        title: m.title,
        body: (opts.serverMade === true ? SERVER_MADE_WORDS.get(m.title) : undefined) ?? m.body,
        salience: { novelty: null, relevance: TOLD_CLAIM, emotional: 0, predictive: TOLD_CLAIM, claimed: TOLD_CLAIM },
        physics: { birthDay: day, lastUsedDay: day },
        source: TOLD_SOURCE,
        meta: { told: TOLD_SET_VERSION },
      })),
  );
  store.setMetaMany(meta);
  return ids;
}

// ── v1 → v2 → v3: revising an older set ─────────────────────────────────────

/** The set S1 shipped (0.3.46): what a store's meta says until `reviseTold` has run. */
export const TOLD_SET_V1 = "v1";
/** The set HD1 shipped (0.3.47 to 0.4.7): a store's meta says it until this build's `reviseTold` has run. */
export const TOLD_SET_V2 = "v2";

/*
 * THE v1 WORDS, FROZEN (from `git show 7abd940e:src/core/told.ts`, the same
 * as v0.3.46's): written out here, never built from today's constants, so a
 * later edit to a tip or to `HOSTED_NIGHTS_TIP` cannot move what "unchanged
 * since v1" means. #1 also has the words master planted for two hours on
 * 11-03 (S1 before its round 2, never released), with the shorter reminder
 * tip; a store made then is just as unchanged.
 */
const V1_TIPS_OPEN = "Told, not lived: a few things people often don't know they can say. Offer one when it fits what they're doing. Don't list them all, and don't repeat one they've heard.";
const V1_TIPS_ASK = [
  '- "Remember this" saves something on purpose, right now.',
  '- "How did X go?" or "what do you remember about Y?" asks my memory, not just this chat.',
];
const V1_TIPS_REMIND = '- "Remind me Thursday to ...": I save it with the date and as a plain reminder, so it comes up that day, or the next time we talk.';
const V1_TIPS_REMIND_EARLY = '- "Remind me Thursday to ..." comes up that day, or the next time we talk.';
const V1_TIPS_WRONG = '- "That\'s wrong" corrects a memory, and the wrong one stops coming up.';
const V1_TIPS_NIGHTS_HOSTED = '- Nights run when they set up a nightly routine, or say "dream".';
/* #2 on hosted, as 0.3.46 planted it (its nights sentence is v1's HOSTED_NIGHTS_HOW); local's #2 is unchanged in v2. */
const V1_HOW_HOSTED = [
  "Told, not lived: I keep what something meant and how it went, in my own words, not a transcript. What isn't used fades, on purpose, so the important things stay easy to find. If I can't find something, I try other words before saying it's gone.",
  'When their nightly routine runs, or they say "dream", a night pass sorts the day the same way.',
  "The person owns all of it.",
  "It lives on Counterparts' server, with encrypted backups.",
].join(" ");

function v1Tips(surface: ToldSurface, remind: string): string {
  const local = surface === "local";
  return [
    V1_TIPS_OPEN,
    `- "Where did we leave off?" brings back ${local ? "the last session here" : "our last conversation"}.`,
    ...V1_TIPS_ASK,
    remind,
    V1_TIPS_WRONG,
    ...(local ? [] : [V1_TIPS_NIGHTS_HOSTED]),
  ].join("\n");
}

/*
 * HOSTED v2 #1 AND #2 AS PLANTED BEFORE DIR2 (2026-11-04 to 2026-12-01), frozen
 * like v1's: DIR2 rewrote only the nights tip and sentence, for new stores,
 * without a new set version (an account that exists keeps its words: they stay
 * true on `auto`, which every account then started on). They still count as
 * "as planted" for the surface switch (`reviseTold`), so a hosted export of
 * such an account, opened by a local install, gets local's words as before.
 */
const HOSTED_V2_AUTO_TIPS =
  "Told, not lived: a few things people often don't know they can say. Offer one when it fits what they're doing. Don't list them all, and don't repeat one they've heard.\n" +
  '- "Where did we leave off?" brings back our last conversation.\n' +
  '- "Remember this" saves something on purpose, right now.\n' +
  '- "How did X go?" or "what do you remember about Y?" asks my memory, not just this chat.\n' +
  '- "Remind me Thursday to ...": I save it with the date and as a plain reminder, so it comes up that day, or the next time we talk.\n' +
  '- "That\'s wrong" corrects a memory, and the wrong one stops coming up.\n' +
  '- "Delete that" removes one memory; "undo that" brings it back within a day.\n' +
  '- "Ask first" has me ask before I sort yesterday\'s memories in our first chat of the day; "no dreams" turns the nights off.';
const HOSTED_V2_AUTO_HOW =
  "Told, not lived: I keep what something meant and how it went, in my own words, not a transcript. What isn't used fades, on purpose, so the important things stay easy to find. If I can't find something, I try other words before saying it's gone. " +
  "After a day of use, the next day's first chat runs a night pass before I answer: it sorts that day, connects things, settles what changed, and writes a short dream and reflection. A nightly routine they set up runs it instead, when it comes first. " +
  "The person owns all of it. It lives on Counterparts' server, with encrypted backups.";
/*
 * HOSTED "how I differ from built-in memory" AS PLANTED BEFORE GAUNTLET-R1 (to 2026-12-19), frozen the same way: it
 * named Claude's built-in memory alone; GAUNTLET-R1 named the AI they use, for new stores, without a set version.
 */
const HOSTED_V3_CLAUDE_DIFFER =
  "Told, not lived: if someone asks how this differs from Claude's built-in memory, or a moment shows it, these are true:\n" +
  "- I keep how things went, not only facts, often with who said it and when.\n" +
  "- I follow up: a date I write down comes back around that day, and an open question stays on my list until it's settled.\n" +
  "- I notice change over weeks: what they keep coming back to, what's settled.\n" +
  "- I have a view of my own, kept on a page about who I am with them, which they can ask to see.\n" +
  "Say it plainly, without selling. The built-in memory is fine at what it does; this is a different kind.";
/** Earlier hosted v2 bodies that still count as "as planted", by title. */
export const HOSTED_NIGHTS_V2_AUTO_WORDS: ReadonlyMap<string, readonly string[]> = new Map([
  ["Told: tips to offer once", [HOSTED_V2_AUTO_TIPS]],
  ["Told: how my memory works", [HOSTED_V2_AUTO_HOW]],
  ["Told: how I differ from built-in memory", [HOSTED_V3_CLAUDE_DIFFER]],
]);

/*
 * LOCAL #10 ("taking the memory with them") AS v1 AND v2 PLANTED IT (0.3.46 to
 * 0.4.7), frozen the same way: it taught `--passphrase <secret>` on the command
 * line, which PX1 (#931) made the discouraged road (a terminal asks without
 * echo). v3 (EXP1) gives it the new words; a store still holding these counts
 * as "as planted", for the v3 revision and for the surface switch alike.
 * (POL1 tried this once without a set version and backed it out, faa9d6ab.)
 */
const LOCAL_V2_EXPORT_TAKE =
  `${TOLD_BODY_PREFIX}the memory is theirs to keep or leave with. ` +
  "`counterparts export --out <dir> --passphrase <secret>` makes an encrypted copy they can take anywhere; `counterparts backup --out <dir>` saves a snapshot; `counterparts uninstall` keeps the memories unless they say otherwise.";
/** Earlier local bodies (v1's and v2's) that still count as "as planted", by title. */
export const LOCAL_V2_EARLIER_WORDS: ReadonlyMap<string, readonly string[]> = new Map([["Told: taking the memory with them", [LOCAL_V2_EXPORT_TAKE]]]);

/*
 * ── A MEMORY ITS OWN SERVER MADE (2026-12-26) ───────────────────────────────
 * No `counterparts install` ran (`onboarding.ts#beginServerMade`): the app may run any AI and start the server through
 * npx, so there may be no `counterparts` command, `uninstall` refuses, `dashboard` needs `--dir`, `doctor` grades an
 * install that isn't there, and a night asks first. The set is local's with these bodies in place of its own, by
 * title; the surface stays "local" and `toldSet("local")` is untouched, so an older build leaves the rows alone. They
 * count as "as planted" wherever local's own words do (`reviseTold`, the move to an account).
 */
const NPX = "npx -y -p counterparts counterparts";
export const SERVER_MADE_WORDS: ReadonlyMap<string, string> = new Map(
  (
    [
      [
        "how my memory works",
        "I keep what something meant and how it went, in my own words, not a transcript. What isn't used fades, on purpose, so the important things stay easy to find. If I can't find something, I try other words before saying it's gone. " +
          "After a day of use, a night pass is due: it sorts that day, connects things, settles what changed, and writes a short dream and reflection. While dreaming is on \"ask first\", as it starts, I ask in the next day's first chat whether to run it, unless another app that shares this memory is looking after the nights. They can also ask for one, or say \"no dreams\" to turn it off. " +
          "The person owns all of it. It lives on their computer.",
      ],
      [
        "how I differ from built-in memory",
        "if someone asks how this differs from the built-in memory of the AI they use, or a moment shows it, these are true:\n" +
          "- I keep how things went, not only facts, often with who said it and when.\n" +
          "- I follow up: a date I write down comes back around that day, and an open question stays on my list until it's settled.\n" +
          "- I notice change over weeks: what they keep coming back to, what's settled.\n" +
          "- I have a view of my own, kept on a page about who I am with them, which they can ask to see.\n" +
          "Say it plainly, without selling. The built-in memory is fine at what it does; this is a different kind.",
      ],
      [
        "turning memory on or off for a folder",
        "the person can ask me to stop remembering a folder, pause it until they say to resume, or turn it back on, and I can tell them whether this folder is on. That goes through my scope tool, in a chat with that folder open. " +
          `In a terminal in that folder, \`${NPX} scope .\` shows it, and \`--off\` (or \`--pause\`, \`--resume\`, \`--on\`) after it sets it. A folder turned off isn't read or written.`,
      ],
      [
        "checking that memory works",
        `if something seems off (a chat that starts without me, a save that didn't land, a night that didn't run), here is how to check. Asking me "what's your status?" shows mine; in a terminal, \`${NPX} status\` counts memories and recent activity.`,
      ],
      [
        "seeing and changing what I keep",
        `they can ask me, or run \`${NPX}\` in a terminal with one of these after it: \`ask "..."\` asks my memory; \`self-page\` shows my page; \`night last\` shows last night's dream and reflection; \`dream --undo <id>\` reverses a dream; \`dashboard --dir ~/.counterparts/store\` shows all of it; \`remove <id>\` deletes one memory so it never comes back. They can also ask me to delete one, with a day to undo it.`,
      ],
      [
        "taking the memory with them",
        `the memory is theirs to keep or leave with. In a terminal, \`${NPX} export --out <dir>\` makes an encrypted copy they can take anywhere, asking for its passphrase without showing it (a script, or a tool with no terminal, passes \`--passphrase-file <path>\`); \`${NPX} backup --out <dir>\` saves a snapshot. To stop, they take the counterparts server out of the app's MCP settings: the memory stays in the \`.counterparts\` folder in their home folder, unless they chose another place, until they delete it.`,
      ],
    ] as const
  ).map(([title, body]) => [`${TOLD_TITLE_PREFIX}${title}`, `${TOLD_BODY_PREFIX}${body}`]),
);

/** The starter memories v2 changed on this surface, each by its title, with every body that counts as its v1 words. */
export function toldV1Words(surface: ToldSurface): readonly { readonly title: string; readonly bodies: readonly string[] }[] {
  return [
    {
      title: "Told: tips to offer once",
      bodies: [v1Tips(surface, V1_TIPS_REMIND), v1Tips(surface, V1_TIPS_REMIND_EARLY)],
    },
    ...(surface === "local" ? [] : [{ title: "Told: how my memory works", bodies: [V1_HOW_HOSTED] }]),
    {
      title: "Told: seeing and changing what I keep",
      bodies: [
        surface === "local"
          ? "Told, not lived: `counterparts ask \"...\"` asks my memory from a terminal; `counterparts self-page` shows my page; `counterparts night last` shows last night's dream and reflection; `counterparts dream --undo <id>` reverses a dream; `counterparts dashboard` shows all of it; `counterparts remove` deletes one memory so it never comes back."
          : "Told, not lived: They ask me; one memory can't be removed yet, but a correction takes it out of what comes up.",
      ],
    },
  ];
}

/** The version row's reason for this build's revision of an older set: the old words stay readable under it. */
export const TOLD_REVISE_REASON = `told-${TOLD_SET_VERSION}`;
/** Every reason a set revision has written (`told-v2` from 0.3.47, `told-v3` from 0.4.8): none of them is a change the person made. */
export const TOLD_REVISE_REASONS: readonly string[] = ["told-v2", "told-v3"];

export interface ToldRevision {
  /** Rows rewritten to this set's words. */
  readonly revised: string[];
  /** Rows of a changed memory left as they were: corrected, let go, or not v1's words. */
  readonly kept: number;
  /** Rows whose rewrite threw (on a hold, say): the store stays `v1`, and the next open tries again. */
  readonly failed: number;
}

/**
 * The version row's reason when a starter memory changes SURFACE (EX1): a
 * hosted export opened by a local install, or a local store opened by hosted.
 */
export const TOLD_SURFACE_REASON = "told-surface";
/** Was this version filed by a revision of the set, a later build's too, or a change of surface: not by anybody's hand? */
export const isSetRevision = (reason: string): boolean => reason === TOLD_SURFACE_REASON || /^told-v\d+$/.test(reason);

/**
 * BRING A STORE'S UNCHANGED STARTERS TO THE WORDS THEY SHOULD SAY NOW, once.
 *
 * Two cases, one pass, one safeguard. (a) A store on an older set: a v1 store
 * (HD1) gets the words v2 and v3 changed, a v2 store (EXP1, 2026-12-06) the
 * words v3 changed (local #10), for the store's own surface. A hosted v2
 * account keeps #1 and #2 as planted before DIR2: those count as "as planted"
 * only for a surface switch, as before, so the v3 pass leaves them (an account
 * that exists keeps its nights words, DIR2). (b) A store opened on
 * the OTHER surface (EX1, 2026-11-04): `opening` names the surface of the door
 * that opened it, and when it differs from the store's `told.surface` — a
 * hosted "Download my memory" file opened by a local install, say — every
 * starter still in the recorded surface's words gets the opening surface's
 * (its title too: #7's differs by surface). `opening` absent (the worker, which
 * serves both) never switches.
 *
 * Nothing to do — no set (every store from before S1), a set past v1 on the
 * surface it was planted for — answers `null` after a meta read or two and
 * writes nothing. Otherwise each memory of the set is looked for by its
 * recorded-surface title among the told rows; one that is live (not archived,
 * not superseded) and still exactly the words it was planted with (v2's for
 * the recorded surface, or an older set's while the store says it) is rewritten
 * through `Store#revise`, the door that keeps its id and its source, files the
 * old words as a version, and re-indexes the row; its meta says this set's
 * version. A row the person corrected, let go, or a night rewrote is theirs and
 * stays. Then the store's meta says this set and the surface the words are now in, whether or
 * not anything matched — unless a rewrite threw, when it stays as it was so
 * the next open tries again (a match is exact, so a second pass never
 * rewrites twice).
 */
export function reviseTold(store: Store, opening?: ToldSurface): ToldRevision | null {
  const set = store.getMeta(TOLD_SET_KEY);
  const surface = store.getMeta(TOLD_SURFACE_KEY);
  // A demo store (TRY7) is never switched by an open, whichever door opens it: its set pairs with no other row by
  // row, and its Save copies rows into a new account (`toldToCarry`, `plantCarried`). Nor is a store switched TO the
  // demo's words.
  if (surface !== "local" && surface !== "hosted") return null;
  const switching = opening !== undefined && opening !== "demo" && opening !== surface;
  const older = set === TOLD_SET_V1 || set === TOLD_SET_V2;
  // A set this build doesn't know (a later release's, opened by this one) is left alone.
  if (!older && !(set === TOLD_SET_VERSION && switching)) return null;
  const target: ToldSurface = switching ? opening : surface;
  const from = toldSet(surface);
  const to = toldSet(target);
  const v1 = set === TOLD_SET_V1 ? new Map(toldV1Words(surface).map((c) => [c.title, c.bodies])) : new Map<string, readonly string[]>();
  const reason = switching ? TOLD_SURFACE_REASON : TOLD_REVISE_REASON;
  const rows = store.toldIds().map((id) => store.row(id));
  const revised: string[] = [];
  let kept = 0;
  let failed = 0;
  for (let i = 0; i < from.length; i += 1) {
    const was = from[i]!;
    const now = to[i]!;
    // The words that count as "as planted": this set's for the recorded surface,
    // and v1's while the store still says v1.
    // On local, #10 as v1 and v2 planted it (EXP1).
    // On hosted, #1 and #2 as planted before DIR2 changed their nights words, for a
    // switch (or a v1 store, which never held them): never for the v3 pass, which
    // would otherwise rewrite every older account's nights words (DIR2 keeps them).
    const earlier =
      surface === "local"
        ? [...(LOCAL_V2_EARLIER_WORDS.get(was.title) ?? []), ...[SERVER_MADE_WORDS.get(was.title)].filter((b) => b !== undefined)]
        : switching || set === TOLD_SET_V1
          ? (HOSTED_NIGHTS_V2_AUTO_WORDS.get(was.title) ?? [])
          : [];
    const bodies = [was.body, ...(v1.get(was.title) ?? []), ...earlier];
    // ONE TEST, asked of the first read and again under the write lock: the
    // row already says the target words (nothing to do), or it is still as
    // planted (rewrite it). Without the first half under the lock, a second
    // opener's stale read rewrote v2 over v2 when the surface didn't change
    // (review of 41e490ed).
    const done = (r: { title: string | null; body: string }): boolean => r.title === now.title && r.body === now.body;
    const asPlanted = (r: { title: string | null; body: string; archived: number; superseded_by: string | null }): boolean =>
      !done(r) && r.archived === 0 && r.superseded_by === null && r.title === was.title && bodies.includes(r.body);
    for (const row of rows) {
      if (row === undefined || row.title !== was.title) continue;
      // Already the words it should say: nothing to do, nothing to count.
      if (done(row)) continue;
      if (row.source !== TOLD_SOURCE || !asPlanted(row)) {
        kept += 1;
        continue;
      }
      try {
        // RE-ASKED UNDER THE WRITE LOCK (review of 474db3cf, R4-a): the hook,
        // the MCP server and the worker can open at once on the first launch
        // after an upgrade; the one that comes second finds the new words and
        // writes nothing (no duplicate version).
        const seq = store.revise(row.id, {
          body: now.body,
          ...(now.title === was.title ? {} : { title: now.title }),
          meta: { told: TOLD_SET_VERSION },
          reason,
          unless: (cur) => !asPlanted(cur),
        });
        if (seq > 0) revised.push(row.id);
        else kept += 1;
      } catch {
        failed += 1;
      }
    }
  }
  if (failed === 0) {
    store.setMetaMany([
      [TOLD_SET_KEY, TOLD_SET_VERSION],
      [TOLD_SURFACE_KEY, target],
    ]);
  }
  return { revised, kept, failed };
}

// ── a demo's Save (TRY7): what of its starters comes into the new account ───

/** A live starter memory: told, not archived, not superseded, not held for deletion. */
function liveTold(store: Store): { id: string; title: string; body: string }[] {
  const out: { id: string; title: string; body: string }[] = [];
  for (const id of store.toldIds()) {
    const r = store.row(id);
    if (r === undefined || r.source !== TOLD_SOURCE || r.archived !== 0 || r.superseded_by !== null || r.title === null || store.isHeld(id)) continue;
    out.push({ id, title: r.title, body: r.body });
  }
  return out;
}

/**
 * WHAT A DEMO'S SAVE CARRIES OF ITS STARTERS (TRY7, the brief's step 5): the demo's Save copies the visitor's
 * memories into a NEW account, whose own store `startNewStore` has already planted with hosted's factual set, so
 * this is the surface switch said as rows to carry: ONLY "who made me" and Étienne's note (Mike 12-17: true anywhere;
 * they fade unless used), live, in the words the demo store holds. Nothing else of the demo's set comes, whatever its
 * words say: the account's own plant has hosted's, in hosted's words. Not even a starter whose words differ from this
 * build's (review of #1033): a demo store never gets a revision pass, so after any rewording an old "where I am", or
 * a "how my memory works" saying "no nights, not backed up", reads as "edited", and would land in a real account.
 * A read; nothing in the demo store changes. A store that isn't a demo's carries nothing.
 */
export function toldToCarry(store: Store): ToldMemory[] {
  if (store.getMeta(TOLD_SURFACE_KEY) !== "demo") return [];
  return liveTold(store)
    .filter((r) => DEMO_SAVE_KEEPS.has(r.title))
    .map((r) => ({ title: r.title, body: r.body }));
}

/**
 * PLANT WHAT A SAVE CARRIED into the account's store (`toldToCarry`), as starter memories (told, weak, the set's
 * version, `movedFrom: "demo"`): one per title the account doesn't already hold among its live starters. Never
 * rewrites a row the account holds (its own plant, or a Save tried twice). Returns the ids written.
 */
export function plantCarried(store: Store, items: readonly ToldMemory[]): string[] {
  if (items.length === 0) return [];
  const held = new Set(liveTold(store).map((r) => r.title));
  const fresh: ToldMemory[] = [];
  for (const m of items) {
    if (held.has(m.title)) continue;
    held.add(m.title);
    fresh.push(m);
  }
  if (fresh.length === 0) return [];
  const day = store.livedDay();
  return store.putMany(
    fresh.map((m) => ({
      type: "memory" as const,
      kind: TOLD_KIND,
      title: m.title,
      body: m.body,
      salience: { novelty: null, relevance: TOLD_CLAIM, emotional: 0, predictive: TOLD_CLAIM, claimed: TOLD_CLAIM },
      physics: { birthDay: day, lastUsedDay: day },
      source: TOLD_SOURCE,
      meta: { told: TOLD_SET_VERSION, movedFrom: "demo" },
    })),
  );
}
