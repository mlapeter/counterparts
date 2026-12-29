# `dream/` — CONTRACT

*This contract guides the work; it doesn't limit it. Anything here, RESOLVED items included, can be raised for discussion at any time and revised when there's a better way (constitution line 13).*

*Added 2026-09-26 from the owner's decisions of that day (dreaming + consolidation).
Working defaults, held lightly: "try it, see how it goes, adjust".*

## 1. Purpose

Let the counterpart dream: a few minutes, once a day at most and only when the owner
says yes, of replaying what was lived since the last dream beside what it resembles,
and changing the store in the ways sleep changes a brain: merge, link, strengthen,
notice a pattern, flag a contradiction, soften a feeling. Keep a dream journal. Never
let a dream pass for something that happened, and make every dream undoable as a whole.

This module holds the RULES and the BOOKKEEPING: when a dream is due, what a dream is
shown, what it may change and how much, the record of every change, and undo. The
dreamer is the model (a background agent the session launches), outside this process.

## 2. Brain analog

- **Deep-sleep replay** (the hippocampus replaying the day during slow-wave sleep and
  handing it to cortex — Wilson & McNaughton 1994; Diekelmann & Born 2010): file what
  happened, link what belongs together, merge near-copies into one trace, and strengthen
  what matters. Here: `merge`, `link`, `replayed` (a return at half weight).
- **REM mixing** (loose associations across distant memories; insight and pattern after
  sleep — Wagner et al. 2004; Cai et al. 2009): `mixing` and `lookback` in the bundle,
  `gist` as the pattern written down, `contradiction` when two memories cannot both hold.
- **Emotional softening** ("sleep to forget, sleep to remember" — Walker & van der Helm
  2009): the sting fades, the memory stays. Here: `feeling-now`, recorded beside the
  original, never stronger than it was felt.
- **A dream journal.** Dreams are remembered as dreams — and, like a person's, talked
  about and thought about during the day, then forgotten unless they are (D1, 2026-10-27).

**Named deviations** (constitution line 12):

1. **A dream is ASKED for.** Humans do not consent to sleep; here the owner says yes, once
   a day at most, because a dream spends his model's time and changes his store.
2. **A dream is not lived, and it is remembered as a dream.** Its words are refused by
   capture (`DREAM_MARK`), its journal is never a memory row, a gist it writes starts
   lower than anything lived (source `dreamed`), and its replays count toward no core
   lane. Human dreams leak into waking memory; this one is kept from doing so on purpose.
   **Rewritten 2026-10-27 (D1), on Mike's decision:** "if humans remember it then so
   should counterparts, humans talk a lot about what they dreamed and think about it
   during the day." So the journal IS recallable — by what it was about, by words and by
   meaning, as a memory is reached (`adapters/mcp/nights.ts#nightsForQuestion`) — and
   wherever recall shows it, it is labelled `[dream]` with its date and `drm_` id and the
   line "dreamed, not lived", so the counterpart says "I dreamed…" and never tells it as
   something that happened. Like a person's dream it is gone by lunch unless it is used:
   untouched, an ordinary question stops reaching it after `DREAM_RECALL_REACH_DAYS`
   lived days; recalled or retold, its reach grows (`dream/recalled.ts`). It stays in the
   journal either way: a question that names dreaming, "last dream" and its id still reach
   it. (Until 2026-10-27 the journal
   was reached only by its id, "last dream", or a question that named dreaming.)
3. **Nothing is lost to a dream.** A merge keeps its originals: since 2026-10-11 (Group 2b;
   decided by random-06, lightly held) each is settled `changed` under the merged memory
   through the one door (`reconsolidation.ts#supersede`, source `dream-merge`) — faded ×0.5,
   live, labelled earlier, hidden behind the merged memory in ambient recall and folded under
   it in facts mode — and leaves by its own curve. Merges from before were archived with a
   forwarding address. The whole dream can be undone, and the owner can undo one original.

## 3. Keeps

- **Sleep changes memory offline** [v0: auto-consolidation on a cycle; the field guide's
  consolidation]. `sleep/` stays arithmetic-only; this is the part that needs a model,
  and so it is a separate, asked-for act.
- **Recall's gates** [v2 recall §9.1]: a dream is shown only what could surface in the
  session that launched it — no archived, superseded, protected or schema row. (Nothing
  confidential outside the owner's own session, until that mark was retired 2026-10-21.)
- **Versions, never deletion** [constitution 7; store §16]: a merge settles over its
  originals (before 2026-10-11 it superseded them); undo restores.
- **One door per act, every claim mechanized** [mcp §5 G2]: one tool, `dream`, with
  phases.
- **The authorship doctrine's provenance** [owner ruling 2026-08-29]: a dream's gist is
  minted on its own channel, `dreamed`, engine-set.
- **#238's idea**, harvested for returns rather than here: what the display prompts is
  not evidence.

## 4. Drops / simplifies

- **No model call in this module**, and none in `sleep/`: the dreamer is a background
  agent the session launches with its own tools.
- **No dreaming nobody chose.** The default asks the person, in their terminal; only the
  owner's `auto` lets the host start the run on its own (2026-09-29).
- **Settling is mostly not the dream's** (2026-09-29, held lightly). A dream flags a pair
  (an unsettled row in `contradictions`); the pair is raised awake next session, and to
  the owner when it is about him. A dream MAY settle a pair it was shown when the reason
  is plain (`settle`, `why` required), and the trail names the dream.
- **No promotion.** A dream nominates; only a core lane at consolidation promotes.

## 5. Contract

### 5.1 The line — the nightly run starts (2026-09-28, working defaults, held lightly)

- **The owner's setting**, `auto` | `ask` | `off`, default `ask` (2026-09-29; `auto`
  until then) — in the store's meta
  (`dream.setting`), so the hook, the MCP server and the console read one value. Set by
  the dream tool's phase `setting` (the owner saying "no dreams" in conversation is
  `off`) and by `counterparts dream --setting`; reversible the same way; recorded on the
  `dream.ask` row with what it was; shown by doctor's Dreaming line and by
  `counterparts dream`.
- Due when: not observer; the store has lived more than one day; no dream journaled
  this CALENDAR day (the I32 reason the writer already followed: the lived clock
  advances inside the sleep cycle, so a gate on it can miss nights); the setting not
  `off`; no run under way (a dream begun and busy within `ABANDONED_AFTER_MS`); the
  day's line neither given nor declined — or given to a run that was LEFT BEHIND
  (below); and at least `MIN_NEW` showable memories made since the last dream. Fewer:
  nothing runs, and they carry over (new is since the last dream).
- Raised on the first prompt, at most once per calendar day across every session (the
  `dream_asks` latch, `launched` or `offered`), in TWO renderings from one gate
  (`offer`, 2026-09-29): a line for the MODEL (the hook's `additionalContext`) and a
  line for the PERSON (the prompt hook's `systemMessage`, shown in the terminal). The
  host claims the day (`claimOffer`) only once it knows the person's line is leaving;
  unclaimed, the model's line is taken back too and the next prompt offers it again.
  `askLine` is offer-then-claim, for callers with no terminal. Every rendering for the
  model tells it to say the line once, in its first reply, as one plain sentence
  (`sayOnce`, 2026-10-01). A run started by a session nobody watches is HELD
  (`holdTold` → `heldTold`, worded for the reading session, while the run is still
  going → `claimHeldTold`, an event latch per run): the host's rule for who may claim
  is the adapter's (claude-code CONTRACT, "Only a session someone can see").
  `ask` (the default): the person is shown "I haven't dreamed since … (N new memories).
  Say "dream" to start, or "dream on your own" to let me do it each day." The model
  does not ask again; "dream" is `launch` → one background agent, "dream on your own" is
  `setting auto` and then today's run the same way, not today is `decline`.
  `auto` (2026-09-29): HEADLESS — the host claims the day and starts the run itself in a
  windowless session (claude-code `night-run.ts`); the model launches nothing and is
  told so, and the person is shown "dreaming in the background (a few minutes). Say
  "no dreams" to turn it off." when there is room. When that run could not do its job —
  `could-not-start`, or `timed-out` / `failed` / LOST (a `started` row past its watchdog,
  what the host says it slept through (`sleptMs`, 2026-11-01) and `NIGHT_LOST_GRACE_MS`) having begun nothing — the line falls back to an ask with the
  reason, at once: "I couldn't start dreaming on my own: <reason>. Say "dream" to do it
  here." — recorded `offered` after `could-not-start`, not counted as a relaunch. A run
  still inside its watchdog makes the gate `dreaming-now`, whichever day it started (a run
  asleep past midnight goes on; 2026-11-01, review of #712). The next calendar day tries
  headless again. "No dreams" takes effect from the next run; a run in flight finishes,
  and the owner is told so (owner decision D).
  THE CATCH-UP ALONE (2026-10-11, `catchUpOffer`): under `auto`, when the gate says
  `too-little-new` or `first-day`, the day is unclaimed and no run is under way, the host
  may claim the day with a silent headless offer carrying `dreamSkipped` — when it finds
  write-ups from an earlier day owed (the host's question, not this module's). The run
  writes them up and skips its dream and reflection; its row is `done` with both children
  `skipped: <reason>` (`dreamSkippedOf`), never a failed dream, and the `dream.ask` row
  carries the reason. A later dream that day comes only through the ordinary relaunch, once
  the queue reaches `MIN_NEW`. OWED WRITE-UPS COUNT AS NEW (S2, 2026-10-26,
  `OWED_COUNTS_AS_NEW`): when the reason is `too-little-new` and the queue plus the sessions
  owed from an earlier day (one each) reach `MIN_NEW`, the host drops `dreamSkipped` and the
  night runs whole — the catch-up first, so what it writes is in the queue when the dream
  begins. `first-day` stays the catch-up alone. Such a night says so (`night:owed-as-new`,
  S2 review): after its catch-up it reads the queue again (`Dreams#queuedNew`), and when what
  the catch-up wrote did not bring it to `MIN_NEW` (a seat that refused or failed it, a writer
  that found nothing) it ends as the catch-up alone, `skipped: too-little-new`, rather than
  running a writer, a dream and a reflection on too little new every night the debt stays.
  THE FIRST MEETING'S DAYS (2026-10-12, `DreamContext.holds`, `onboarding.ts#meetingDay`):
  on the first meeting's first offer day, on a later day it was begun (`offered`) and is not
  finished, and on the day it finished,
  the gate says `meeting-day` before anything else but observer — no line, no headless
  run, no catch-up alone. The first dream of a new install waits for its next lived day
  and never dreams on half a meeting. A store with no meeting keys is never held. "Undo
  that dream", said, is the dream tool's `undo` phase (`Dreams.undo`, as `--undo` is);
  never in the nightly run.
  `off`: nothing.
- **`auto` from before 2026-09-29 is reset once** (owner decision A): its meaning changed,
  so an explicit `auto` in a store's meta becomes `ask` on the first hook prompt of this
  version (`resetAutoOnce`), recorded on `dream.ask` (`by: upgrade`), and the owner is told
  once. A setting chosen on this version is never reset.
- **The headless run's record** (2026-09-29): one row per run, the latest in the store's
  meta (`dream.night`: run, date, state `started` | `done` | `partial` | `failed` |
  `timed-out` | `could-not-start`, reason, exit code, its watchdog, the PARTS that ran —
  writer, dream, reflection — and the dream and reflection it produced), each state
  on the `dream.night` event log latched by run and state. Ids, codes and times only.
  Doctor's Nightly run line reads it; the dashboard can later. Since 2026-10-09 the host
  adds what the child's transcript said: `transcript` (`read` | `absent` | `unreadable`)
  and, when read, `spills` — results the host cut to a preview.
- **The hand-back of a headless run** — the dream's own line (`handBackOf`) and the
  morning share — has no agent to return to a session, so once the run has ended the
  next prompt anywhere, the launching session included, carries both, once ever (a
  latched `dream.night.handed` event, then `handedAt` on the row so later prompts only
  read; the share through `Reflections.carryLine`). A partial run's line says it was
  partial; a reflection-alone run hands back its share only. A run with `spills` adds one
  plain line (`nightSpillLine`, 2026-10-09) — handed back even when it journaled nothing.
- **A run left behind does not use up the day.** A dream begun, never journaled and
  quiet for `ABANDONED_AFTER_MS` (30 minutes: its session closed and the background
  agent went with it), today's or yesterday's, makes the line due again once the line
  itself has been quiet as long — and with `auto`, so does a launch no dream followed
  (headless or not: a headless run cut off is started again headless).
  At most `RELAUNCHES_PER_DAY` (2) a day, a compare-and-set on the latch
  (`reclaimDreamAsk`); an `ask` nobody answered is not asked again, but one the owner said
  yes to is (`launch` flips the day to `launched`). A dream that began, changed nothing and
  went quiet does not count as following a launch. A dream journaled today whose
  reflection never finished makes the line start the REFLECTION alone (`reflect launch`
  with the dream's id), under the same latch and cap.
- Never in the headless nightly run's own child. (The reflection that follows a dream is
  the DREAMER's, in the run that dreamed — not a phase of the dream: see §5.4. The page
  writer's separate host-mode child was removed on 2026-09-29.)
- An unsettled pair (a dream's flag, or a settle that was undone) is raised the same way,
  once — the pair's `raised_day` is the latch since v10 — when both memories are
  showable, naming the pair's id and the `note` settle.
- *(Removed 2026-10-09: the ask's read-only preview, `previewAsk`, made for the
  dashboard's Tonight box. The box left the home page in round 4 (#273) and nothing
  called it since; NOTES 2026-10-09.)*

### 5.2 The nightly run, and the dream in it

- `launch` returns the prompt for ONE background agent (same model, same MCP server,
  the session's id), written by this module (`launchPrompt`): the NIGHTLY RUN, in the
  order `NIGHT_ORDER` gives — the owner's call, 2026-09-28: **the page writer, then the
  dream, then the reflection**. The writer first: it reads yesterday before any merge
  archives an original, it survives a session cut off mid-run, and the dream and the
  reflection see the fresh page. Each phase's `next` follows the same list, so another
  order is one line. The writer is the dream tool's phase `writer` (self CONTRACT; it
  claims the night for this session and hands the day and the page whole through the
  tool result); writer and reflection are DIFFERENT jobs, with their own author labels
  (`writer`, `reflection`), every version kept. Since 2026-10-23 (`self.PAGE_SPLIT`, Mike's
  go, an experiment) they write DIFFERENT SECTIONS: the writer every section but `## Core`
  from the day, the reflection `## Core` alone, held at the door (`Self#revisePage`), and
  the headless night runs the writer as a child of its own, first (`launchPrompt({ parts:
  ["writer"] })`), and the dream's child without it (`parts: ["dream"]`). Off: both
  rewrite the whole page, the writer inside the dream's child, as before.
  The HEADLESS night (2026-10-11) asks for the prompt without the reflection
  (`launchPrompt({ reflect: false })`): its first child ends at the dream's journal, and
  the reflection runs after it as a child of its own, from `Reflections#launchPrompt`
  with tonight's dream id, reading the dream from the store with a fresh context.
- PERSON CARDS (2026-12-23, an experiment, off by default; `cards.ts`, read by `../person-card.ts`): a
  last child of the headless night, only where the store's `dream.cards` is `on` (`counterparts dream
  --cards on`). First the sweep, with no model: facts whose source was reworded, corrected, deleted or
  confided come off, and their sources are read again. Then one ask (up to `PEOPLE`, the owner first;
  originals only, whole, within one tool result) and one answer, bounded by what the ask showed. Six
  facts a night, each a memory of its own (`source: dreamed`, `meta.card`, linked to the person and its
  sources, who said it the weakest source's); three best memories a person, chosen from their whole text,
  as links in the person's record (`person.card.<id>`), one changed a night.
  TOLD IN CONFIDENCE, two guards. The code (`../confided.ts`): stated conditions, and what shares half its
  words with the sentence that states one or its neighbours. Something a later confidence may cover in
  other words goes in doubt: off the card at once, and off for good unless the night says it may stay.
  A request that says only "that" ("don't repeat what I told you yesterday", `holdAsk`, read more loosely
  since it only raises a doubt) reaches what was learned on the day it points to, or else in its own
  session and the one before (`person-card.ts#Requests`). Each doubt keeps what raised it (`why`); the
  night is shown that whole, and a `keep` without it is refused and the fact stays in doubt. What was kept,
  and despite what, is on the run's row (`kept`, and `dropped` for what was let go; ids only), and `counterparts
  night` and `dream --show` print it. What is let go only for a request that said "that" has its memories
  read again. Short things the owner said lately of nobody asked about are shown too, for a request in words the code doesn't know.
  Then the night's model, shown the confidences beside each card, takes off what they cover; what it takes
  off or flags is remembered (`person.held`), and so is what it reads as "don't repeat that" in words of no
  list (`person.asked`, the answer's `requests`): that
  reaches its own talk and the one before, or one day it names, never a month; what it took off is on
  the run's row and printed, and is listed whole the next night, on every card, for the night to `keep`. The run's row keeps what each changed card was
  and became (`before`, `after`: ids only), and `undoCardsNight` puts one back: with its night's dream
  (`dream --undo`) or alone (`dream --undo-cards [run]`). What a later night changed stays; what the night
  called a confidence stays one, and nothing one gives away comes back; what it read as a request no longer
  is one. All of it or none; what was deleted since is skipped and counted.
  FAIR TO THE PERSON (2026-12-23; the words in `../card-words.ts`, no store and no writes). THE RULE FOLLOWS THE
  PERSON, NOT THE CARD: `../person-card.ts#quietPeople` says once, for every card and the night, who isn't to be
  spoken of. `out`: a plain request ("don't bring them up again"), at once, for as long as it says ("tonight", "for a
  while") or for good, until a command or the owner's words lift it (`person.out`; for words of no list the night is asked
  of every note it reads whether it asks not to have them mentioned, `mention`, and one it leaves unanswered stays unread;
  `person-cards-show hide|unhide`; "again" or "ever" has no end, and a shorter ask never shortens a longer one).
  `waiting`: what looks like a loss (`looksLikeLoss`, wide on purpose: any such word
  beside them, by name, as "my son", or as "he"; if several fit, all wait. A note means the people it names; naming nobody, those the
  store linked it to. With neither, or with a "he" beside the name, a death, a parting or a request may be about whoever was named last: A GUESS (`inOrder`, `mayGuess`), which only holds them
  (`over.how` `held`, not `gone`) until a night has said whose it is. No code writes "died" or a request on a card by it), or what told of one was changed, replaced
  or deleted, before or after a night read it. `died`, `ended`: as a night read it (`ended`, `endedFrom`; the record's `over`). A note
  that tells of a death is asked about each person it is shown for, on their own (`diedAsked`): `died`, "yes" or "no", decides over `ended`. Out or waiting, their
  card shows nothing and nobody else's mentions them, until the request ends or a night has looked. Died or ended: no
  place at the start; other cards say only what was written after, of the dead in the past tense; their own card is
  what is plainly past, or, of someone parted from, plain facts and no best memories (`intimate`).
  ONE RULE FOR EVERY HOLD (2026-12-23): two things release someone. The owner's `unhide --not-a-loss`, read by a night or
  not. Or a night's `ended: "no"` naming, in `endedFrom`, a memory it was shown whole: what holds them, found to be no loss
  (never once a night has read one there; each that isn't named still holds), or one newer than everything told of the
  loss, that plainly shows them living these days or takes it back (`livesOn`, a short list on purpose: "he rang this
  morning"; not "I miss him", "his cousin came", "I dreamed he rang") or, after a parting, that they are together again.
  A DEATH IN PLAIN WORDS (`plainLoss`: "he died", "his funeral"), one a night has read, and one whose words are gone take
  two nights on two of the owner's own days that say the same (`doubted`), and so does a plain death read as "over". A loss erased or deleted is always
  written down (`gone`, no word of it): while it stands, no other line found harmless frees them. Of an erased
  memory no hash stays with the cards, and its id leaves the card records and the nights' before and after (`forgetErased`);
  at most a bare id is left, in the last ask, the list of what was read, beside a night's counts, and in `person.out`
  when the memory that asked to leave someone out is erased. A relation stands
  while one memory that told it does; a doubt whose reason was erased is judged once more, and settled. Known: a change
  of time zone can make two days of one evening. No answer, nothing named,
  an edit, a deletion, an undo, `clear` and words in chat release nobody; `test/person-cards-night.test.ts` ("what releases
  someone, and what never does") has each against each, and every real loss beside every harmless line. Someone held is
  asked about `ASK_HELD` nights running, then every `ASK_HELD_MS`, sooner with news; a confidence that holds them comes first
  in the night's list of confidences. Plain `unhide` lifts only a
  request, and says what still holds someone (`person-cards-show` lists who, since when, why, by memory id, and the command that lifts it). When unsure, hide:
  talk of things that die ("killed the process") counts for nothing only in a sentence with nobody in it.
  Such a memory erased before any night (`holdForErased`): the card stays held, with no word kept of why, by the same rule. "Until I'm ready" has no end; "for a while" does, and then the person is back when named,
  and at the start only once the owner has spoken of them.
  NEWS HOLDS THE CARD (decision 24, `person-hold.ts`; only while the switch is `named-and-start`). Someone with a
  memory no night has answered for, as it reads now, is left out of every start, and off other people's cards, there and when those are named.
  Named, one line instead of the card and nothing else: there is something newer, look it up first (`somethingNewer`, `Holds.newer`), the same whatever was
  told. By name, or by what they are to the owner (`saysRole`: "my cousin" is every cousin, till the next night's look; "my cousin Bram" is Bram, "the child process" nobody). Or saved with `updates` on a memory about them, linked to it or not: "He died on Sunday" names nobody (the held update's event, noted by the next night in `maybe`). NO WORDS ARE JUDGED: about half of everyday ways to say "don't bring them up" got past the lists. What a list does find (`quietPeople`) still shows nothing at all.
  When a night answered `lost` or `unclear`, the other line, that the card may not be current (`notCurrent`). Of any other confidence a night says `nothing`, or `something`
  and takes off the facts it makes untrue (`noLonger`). Never said: the confidence itself, nor a fact that hints at it.
  KNOWN GAP: a request that names nobody ("please don't repeat that") covers a fact already on a card only when the note says nothing else (`holdAsk`).
  WHO IS READ FIRST: a possible loss (by its words, or felt `HOLD_LIMITS.FELT` or more), then anyone else held, by news or by a confidence.
  Shown to a night and not answered for, a thing holds still: time releases nothing. It is asked once more that night (`mention`), and first the next (`HOLD_LIMITS.AGAIN`).
  A memory corrected since is no news, what corrected it is. A night releases what it read by giving that person an entry; what it can't
  write from (a confidence that may be a loss, an unclear name, a long one) only by answering that it changes `nothing`. Whoever is
  held is asked about first, those with a place at the start before the rest, the owner beside the `PEOPLE` others; what holds them is read before anything older.
  ONLY WHAT WAS TOLD SINCE THE SWITCH, and the day before it (`startFrom`), holds anyone: on a store of 16,000 memories waiting for
  all of it left the start empty for weeks. And of what is older each person's four newest and four most felt (`Holds.keys`, chosen once, by the
  first night), read before anything else: a softly worded death is nearly always one of those. A death, a parting or a request from any time still hides them until a night has judged it,
  found by words over everything told (`quietPeople`, and once more when a card is new). Switching off forgets when it began; `person.hold.<id>` stays. `person.hold.<id>` keeps ids, hashes and answers, no words; `unhide <id> --not-a-loss <memory ids>` lifts what it names, and only that; with no ids it lists what holds them.
  `test/card-losses.test.ts` holds the wordings, both sides, and every change runs against all of it. `noLonger` takes
  a fact, or every fact from a memory, or a relation off, holds nothing, and refuses an id it can't place. `unfair`
  refuses character, illness (one switch, `HEALTH_SAID_BY_OWNER`) and former names, when written and again when shown;
  a claim that is somebody else's says whose, and a private one is refused. `person-cards-show clear` erases every
  card fact (`forgetCards` for the rest). A card fact is never merged, folded, reflected on or
  deduplicated (`showable`, `sleep/dedup`), nor given to the page writer, the tagging or any other model
  but the cards' own ask (`test/person-cards-readers.test.ts` lists every wide read), and a hold on its source, or on the copy its source was joined
  into, holds it too. A dream started in chat, and a hosted one, write no cards yet.
- THE NIGHT'S TAGGING (2026-10-21, wave 2 lane B; `tags.ts`, lightly held): a third child of
  the headless night, after the reflection, on a small model and NOT in the dream's room (its
  intake is the night's narrowest pipe). It answers through the dream tool's `tags` phase:
  untagged memories (`TAGS_BACKFILL_PER_NIGHT`, recent and strong first, the store's words
  shown for reuse), look-alike tag pairs (`TAGS_MERGE_ASKS_PER_NIGHT`; "unsure is false"), and
  cards with no subject kind (`TAGS_KINDS_PER_NIGHT`). What it writes is the night's: tags
  `via: night` only on a live memory with none, merges `via: night`, a kind only on a named
  card with none, with who set it (`schemas.subjectKind.<id>`), and a row per run
  (`tags.night.<run>`); every item it cannot take is refused by name. `undoNightTags(sinceAt)`
  takes a night back. Not started when `TAGS_NIGHT` is off or there is nothing to ask.
  *Review of #576:* the `tags` phase is served to the tagging child alone
  (`COUNTERPARTS_NIGHT_CHILD=tags`), and that child is served nothing else of the dream tool.
  The answer is bounded by the ask: reading it records what it showed (`tags.ask.<run>`), and
  only those memories, pairs and cards are taken — nothing without a recorded ask. A memory
  is "untagged" when it has no tag of its own (`write`, `carried`, `night`); a card's name
  alone does not count. Titles and names are flattened to one line in the bundle. Undo
  follows a carried copy through the revisions that declared it (`meta.updates`), and
  clears only a kind still as the night set it.
  *2026-10-22 (wave 2 follow-ups):* the owner's door is `counterparts dream --undo-tags
  [run]` (`undoTagNight`): the newest night not yet taken back, or the named night and every
  one after it. Its undo starts just after the previous night's record (a night's writes
  follow the previous answer), and `undoNightTags` takes `runs` so a kind is cleared only
  when one of those runs set it — an earlier night on the same date keeps its own. Each
  night reached is marked `undone` on its record, whose `at` is on the store's clock (the
  one its tags' `created_at` read). The cards the night sorts now include the ones the old
  birth-kind rule had marked: the tags phase gives those back once (`sleep/` CONTRACT).
- `begin` refuses under observer, when a dream was journaled this CALENDAR day, while
  another session's run is busy (`dreaming-now`), and when nothing is new. A dream LEFT
  BEHIND — begun, never journaled, quiet for `ABANDONED_AFTER_MS` — is RESUMED when it
  changed something and is today's or yesterday's: the same dream, moved to this
  session, today and this lived day, its changes standing and counting toward its
  limits, its bundle composed again (marked `resumed`, with what it had changed). One
  that changed nothing is closed (`undone`) and a fresh one opens; one older than
  yesterday stands as it is and new-since counts from it. Otherwise it records the dream
  and returns the bundle: the self page,
  the wake, journal chapters since the last dream, the owner's names and the memories
  about him, every new memory with its `NEIGHBOURS` nearest older ones (the static
  embedder's vectors, or the token index), `MIXING` loosely related older ones, the
  `LOOKBACK_COUNT` strongest-feeling memories from about a week back, and WHAT'S ON MY
  MIND (2026-09-27, `mind.ts`): up to five open things — a memory dated in the next two
  weeks, a pair a dream flagged that still stands, where the work stands in a directory
  (a handoff's first line, words only). Not new; the dream may draw on them. The ids
  shown are recorded on the dream; nothing else can be changed by it.
- **The queue, tonight's room, and parts** (2026-09-28, build B; working defaults, held
  lightly — `fit/` CONTRACT states the principle; read whole and ranked by value ×
  fragility since 2026-10-11, Group 3 part C). "New" is every showable memory that no
  dream that stands was shown (read from the dreams' own `shown`; a dream being resumed,
  or one the next `begin` will resume or close, is passed over) and that is still within
  reach on its own curve (`physics.REACH`), born since the first standing dream's
  `FIRST_DREAM_DAYS` look-back (a store's life before it dreamed is not a backlog), plus a
  refused fold's carried parts. The whole queue is read — no positional cut. The
  per-prompt gate's `MIN_NEW` counts it only `ASK_QUEUE_DAYS` back, newest first (a floor,
  said as one). `begin` ranks it by replay priority = value × fragility (`replayPriorityOf`:
  value = salience on the curve + how strongly felt + 0.4 dated + 0.3 on my mind;
  fragility = `1 − strength` on the next lived day, at least `FRAGILITY_FLOOR`), carried
  fold parts first and together, and takes tonight's new memories in that order while their lines,
  and their neighbours', fit `FRESH_SHARE` of `NIGHT_CHARS`; the rest WAIT for the next
  night, counted in the bundle (`queue`), the tool's `how` and the hand-back. A
  never-dreamed memory leaves the queue when it falls below reach, and how many did since
  the last dream is said (`agedOut`, a name kept from the fixed window it counted before).
  Every memory shown has a line at least and says why
  it is here, what it is about, its strongest feeling and its whole length; the most
  important come whole (up to `DETAIL_CHARS`, else an excerpt with its length). The
  journal comes as ENTRIES, cut at the chapter headings: only the entries added since the
  last dream (how far it read each episode is kept in its index), a line each, the most
  important whole. A bundle longer than one tool result — measured as the MCP server sends
  it — comes in parts (phase `part`). A merge or a gist records the fidelity it was made
  from (`detail.fidelity`: whole, excerpt, line — or whole, looked up since).
- **Whose words** (2026-12-22, lightly held): a memory marked as the person's words says "they said" in the
  bundle, so the prompt's own rule (never list a ruling) can be followed. Nothing is refused by it.
- **Lean bundles — an experiment, started 2026-10-23 (Mike's go; `LEAN_BUNDLE`, on).** The
  dream's and the reflection's bundles go out as plain lines under a legend said once —
  a memory a line, its fields in a fixed order, a field at its usual value left out —
  never as JSON inside the tool result's JSON, and with SHORT IDS for the run: `m1…`
  for memories, `c1…` for journals (`c2#3`, a chapter). The map is kept on the run's fit
  index (`fit/AliasMap`), append-only: a resume extends it, a later part and a recall
  read it, and a reflection's starts as its dream's, so one number is one memory all
  night. The doors (`dream` propose, `reflect` finish and settle, `recall` ids and handle)
  read a short id back to its real one on the keys that carry ids (`fit/ID_KEYS`), never
  on words; a real id is still taken; a short id the run never handed out is refused by
  name where it is used. Everything stored names real ids. The dream's journal comes as
  each chapter's summary (written, else its opening as an automatic summary keeps it)
  with its address and whole length, never its whole words: a lookup reads the chapter.
  `propose` and `finish` answer with counts, what was made, notes, and every refusal
  whole. Off: the bundles and the answers are as they were; a run keeps the shape it
  began with. THE ROOM SCALES WITH THE DAY (same date): the memories' share of tonight's
  room is at most `NIGHT_ROOM_BASE` + `NIGHT_ROOM_PER_NEW` × the queue, never more than
  `NIGHT_CHARS` gives and never less than every candidate's line — a quiet night spends
  less on whole words and shows the same memories; a busy store is unchanged.
- **The day's replay — an experiment, started 2026-10-19 (feedback-loop build, part E;
  check on ~10-22, two lived days after install).** Trying this to see whether the day's
  own use, fed back into the night, changes what the dream replays and links. `day.ts#readDay`
  reads the stretch since the last dream's start from rows the day already leaves:
  `recall.credit` (opened, quoted, `drewOn`), `recall.rated`, waking `returns` (every source
  but `dream`, `reflection`, `legacy`) and `recall.decision` (shown). Each memory gets its
  strongest mark: `reward` (`drewOn` or rated 3), `used`, `useful` (rated 2), `shown` (never
  if rated 0 in the stretch). A queued memory's replay priority is multiplied by
  `1 + DAY_LIFT[mark]`. Up to `TODAY_COUNT` used / useful / reward memories are listed in the
  bundle as `today`, strongest first; one already dreamed joins in the role `today` (fit
  priority `TODAY_FIT`, between `new` and `on-mind`; it takes over a neighbour's or a mixing
  role, and a look-back one keeps its own); a queued one that is not tonight's new
  is left out (shown, it would leave the queue undreamed). Pairs used together in one
  session, both shown, are listed as `todayPairs`, at most `TODAY_PAIRS`. The launch prompt
  says what both mean. Physics and the dream's limits are unchanged: the dream still chooses
  what it replays and links. A night with nothing new still does not dream (`nothing-new`).
  The `dream.begun` row counts `today`, `todayReward`, `todayDreamed`, `todayPairs`,
  `freshMarked`. Revert by setting `DAY_LIFT` to zeros and `TODAY_COUNT` to 0, or by
  reverting the commit; nothing is stored differently.
- **A memory leaves the queue once it was delivered** (2026-10-10, Lane 0; working
  default). When the run's transcript shows the host cut a dream part to a preview and the
  part was not fetched again whole, `requeueSpilled` takes that part's new memories back
  out of the dream's `shown` (a cut `begin` returns the whole fresh list, which rides in
  part 1), except any the dream acted on (a standing change names it, or it looked it up).
  They rejoin the queue; the count rides on the run's row (`requeued`), the
  `dream.requeued` event and the morning's spill line. Without the dream's own index the
  cut parts are counted `unattributed`, never guessed.
- `propose` applies each change on its own, within per-dream `LIMITS`, and records it
  with what undo needs (ids and numbers only):
  `merge` (two or more near-copies, not core, into one memory in better words, under
  the strongest original's kind when the kinds differ; the
  merged memory stands where the strongest original stood, carries their returns,
  feelings and trait nudges — each nudge keeping its source, model and moment, each
  feeling its source, its recorded-later date and (since 2026-10-02) its moment — and
  inherits their links; since 2026-10-11 it also takes the strongest original's `about`
  mark, its setter, and its writer's fields (who said it, its status, when) — a personal
  mark (me, us, owner) from any original wins over a work or world one, and any mark
  over none — and its era
  standing: an original written before the old-claims cutoff gives the merged memory its
  moment (`meta.eraWrittenAt`) and its `claimedDefault`, so the era reads the merged
  memory as it read that original; `store/marks.ts#inheritFrom`, `store/operational.ts#eraCarriedFrom`),
  **where a merge or gist is filed** (FS1, 2026-11-04; the work rule from counterparts-a0 that
  afternoon, `slices.ts#nightFolder`): by what it is, its own mark and kind as `isWorkMemory`
  reads them (the mark from its sources, as above: `inheritFrom`, `foldMarkFrom` for a fold).
  Work stays work in one folder: the one most of its sources come from, on a tie the newest
  source's; never none, since a work row with no folder reads as personal everywhere. Anything
  else goes under the folder its sources share, else none. Only a directory votes (a host's name
  scope, `claude-desktop:`, doesn't; with no directory, shared-or-none); a source with no folder
  doesn't vote; a night row among the sources votes with its originals' folders, `MERGE_DEPTH` deep.
  So a merge with any me, us, owner or world source, which inherits that mark (`inheritFrom`: a
  personal mark wins, any mark over none), is filed by the shared-or-none branch.
  Until then the launching session's, so a fold of one repo's work landed in another's. Its session
  is still the launching one, and `dreams.scope` still says where the dream ran;
  `link` (both ways, proposed at `LINK_WEIGHT` through
  `associate`, only where there is room, since 2026-09-28), `replayed` (a
  return at `DREAM_RETURN_WEIGHT`, never a use), `gist` (source `dreamed`, citing and
  linked to its sources, salience capped at `DREAMED_CLAIM_CEILING`; since 2026-10-11
  it takes what its sources were about by the merge's rule, a personal mark winning, the
  first named as best — `store/marks.ts#inheritFrom` — and no era standing, its claim being
  its own; D6, §7 Q2), a FOLD (2026-10-11, Group 3 part B, item 15: a `gist` with
  `fold: true` — not an action of its own — saying the standing outcome two or more parts
  add up to; it holds over each part through the one door, `reconsolidation.ts#supersede`,
  how `changed`, source `fold`, `closeFlags: false`: the part fades ×0.5, stays live, is
  labelled folded into the fold (`folded into mem_…`, `part: …, folded in`; until 2026-11-14
  "earlier", which read as replaced — `recall/standing.ts#foldedOver`) and joins its slot. Kept at their own weight, still cited
  and tied: the core, a protected memory, a reading or a world memory, a strongly felt
  `self` or `person` memory (feeling ≥ `FOLD_FELT_FLOOR` 0.5; review 11 C3), a dated one, a dream's own words and an earlier version
  (`foldExemption`). It starts at the strongest strength of the parts it holds over, read before any fade, in
  [`DREAMED_CLAIM_CEILING`, `FOLD_CLAIM_CEILING` 0.6]; its title is its own (no
  `Dreamed:`); the dream picks its kind; it is `me`/`us` only when most of its parts are (`foldMarkFrom`), else their most common other mark. At most
  `FOLDS`, 5, a dream; one past it is refused `limit-reached`, counted on `dream.changed`
  as `foldOverflow` and said in the hand-back; its parts a fold would fade (two or more)
  are CARRIED to the next night's queue as one group (2026-10-11, Group 3 part C: a
  `dream.carried` event; `foldCarried` on `dream.changed`). Counted as `fold`, not `gist`. A later
  `corrected` settle over one of its parts flags it beside the corrector, source
  `fold-source-corrected`; "which folds came from X" is `Store#foldsCiting`, a query over
  `meta.sources`. A fold and a merge KEEP THE IDS THEIR SOURCES NAMED (FI1, 2026-10-30): a last
  line, `Names: mem_…, mem_…`, each as the memory that holds now, at most `SEE_ALSO_NAMES_READ`
  (4) named in all counting the writer's own words, never a source, never one recall couldn't
  show, never one closed to the night; on the change's row as `names`, and `namesPast` when more
  didn't fit. A plain gist doesn't: its sources stay as they were), `contradiction`
  (an unsettled pair in `contradictions`; a pair already standing is left as it is),
  `settle` (2026-09-29: two memories it was shown, `holds` / `over` / `how` / `why`,
  through `reconsolidation.ts#settle`; undone with the dream unless settled since),
  `slot` (2026-10-11, Group 2: a "to-confirm" pair on my mind — the slot detector read two
  memories as one thing's earlier and later state — `same: true` confirms it as a settle
  `changed`, `same: false` withdraws it with its provisional cut put back; at most
  `SLOT_PER_NIGHT`, 4, shown a night, the least shown then the oldest first, beside the ranked items; undone with
  the dream as a settle, or as the proposal it was. *Amended 2026-10-19 — an experiment, not
  a ruling (agreed with Mike; check on ~10-22; revert by setting `SLOT_FADE` back to 0.8): a
  proposal makes no provisional cut (`SLOT_FADE` 1), so it only flags the older for the
  dream; `same: true` is then the only fade, and `same: false` has nothing to put back
  unless the proposal was made before, with its cut on the trail. Trying it because the
  detector was right on 4 of 7 by hand-read and the dream said "not the same" on 3 of the
  4 it judged.*),
  `feeling-now` (the self's feeling today, capped at the memory's peak; the same
  feeling twice in one dream is one record), `nominate-core`
  (the dream's SUGGESTION of what a memory is about — any memory not already core,
  because a dream cannot set the mark and a nomination promotes nothing; recorded in
  `core_events` with the dream's reason), `belief-candidate` (wave 2 lane C3, 2026-10-21;
  Mike's "try it", lightly held: a belief the dream sees across memories it was shown,
  `{subject: "me" | "us" | a name, text, sources}`, at most `BELIEF_CANDIDATES` 2 a night,
  lived sources only — recorded as the change itself and NEVER minted: "the interpreter
  flags; the engine mints". The next reflection adopts it or lets it go; undone with the
  dream. Off with `schemas.BELIEFS_BIRTH`, and then the dream is not asked).
- **Accept and repair; every refusal names what tripped it** (owner direction
  2026-09-28). A change that is refused says the rule and the id or field in `detail`;
  one that was written with something to say (a split emotion, a capped strength, a
  text kept to its cap) says it in `note`. A text over its cap is kept to the cap and
  said, never cut without a word.
- `journal` closes the dream with its entry (kept in `dreams.journal`, never a memory)
  and returns the hand-back line, which begins with the mark — and tells the dreamer to
  wake and reflect (§5.4). The run's final message is the reflection's hand-back, which
  opens with the dream's line.
- Every word a dream writes is redacted of credentials first.

### 5.3 Guarantees

1. **[M]** A dream cannot delete, edit the self page, promote, rewrite a memory in place,
   or change a memory it was not shown (`apply`'s action list and `shown`).
2. **[M]** At most one dream journaled per calendar day (`begin`); a dream left behind
   is resumed, not counted (2026-09-28).
3. **[M]** A dream's words never become a lived memory: the bundle and the hand-back carry
   `DREAM_MARK`; `remember/spans.ts#enters` refuses any turn carrying it; the Claude Code
   reader tags such a block `dream`. Tested end to end: seed, dream, sweep, zero rows.
4. **[M]** Undo reverses the whole batch and is idempotent: originals restored (each
   original's pair undone, its strength back; a merge from before 2026-10-11 un-archived; a
   fold's parts likewise, each pair undone, unless the fold has moved on since: `kept`), the merged memory and gists archived `dream-undone`, links back to
   their prior weights, the dream's feelings, replays and nominations removed. A merge
   whose merged memory has moved on since (revised into a successor, merged again,
   archived or removed) is left as it is and counted (`kept`), so an undo never stands
   originals beside a live successor (review of #251).
7. **[M]** What a dream makes keeps the rules of what it was made from: a dated reminder, a memory the owner
   demoted from the core, and an earlier version (one a later memory holds over: merge the
   one that holds, 2026-10-11) are not merged; a dream's merges are not "new" for the next
   ask; a dream left open is closed to changes once a newer one begins (review of #251).
   *(Its first rule — a merge or gist drawn from a confidential memory is confidential — was
   retired 2026-10-21 with the mark: a dream's new memory carries no confidentiality key.)*
5. **[M]** Under observer stance nothing is written and every phase says so.
6. **[M]** The journal lives in the `dreams` table, never in `memories`: no decay, dedup
   or prune touches it, and it is never a memory row. **Recall reaches it** (D1,
   2026-10-27, rewritten on Mike's line under rule 2): by words and by meaning, read-only,
   labelled `[dream]` with its date and id, beside an answer and never as one of its
   memories. A question that does not name dreaming needs meaning at or above
   `DREAM_RECALL_MEANING_BAR`, carries at most `DREAM_RECALL_UNNAMED_MAX`, shows it as one
   line after the results, and reaches only a journal within its reach
   (`dream/recalled.ts#dreamReach`). A journal past its reach is still reached by any
   question that names dreaming (by its words or meaning, or as the newest), by the answer
   showing its reflection's entry, by "last dream", and by its id. The folder rule goes by
   WHERE THE DREAM RAN (`dreams.scope`), not by what it is about: a dream run in a folder
   set off or paused is not read from another folder, by a question or by "last dream"; its
   id (`drm_…`) still opens anywhere, as a memory's id does. A recall writes one
   `dream.recalled` event (latched per dream per lived day) when the dream was read whole,
   matched by words or meaning on a question that names dreaming, or is the newest and the
   question asked when — and nothing else. Tested through the door:
   `test/dreams-searchable.test.ts`.

### 5.4 Reflection — the waking self (2026-09-27, working defaults)

`reflect.ts`, and the `reflect` tool. Dreaming, reflecting and talking are three things:
a reflection is LIVED, has its own record (`reflections`, with an optional dream id),
usually follows a dream and can run on its own, so the self page does not depend on a
dream having run.

- `begin` refuses under observer and when one already finished this CALENDAR day
  (2026-09-28); given a dream, it must be this session's and journaled. It HANDS the
  reflection, rather than letting it search: WHAT THE DREAM SAW (2026-09-28: every
  memory the dream was shown and what it made, still standing, a line each — citable
  like the rest), the SELF PAGE WHOLE (it was cut at 6,000 characters while a page may
  be 16,384 bytes), the dream (journal, gists, nominations — marked as dreamed), the
  last few days' chapters and memories, its own last few reflections, what's on my mind,
  the self page, the core, the core candidates, the most strongly felt memories that
  could be about me (marked or not), and memories that became core on reflection alone
  since a share last said so — as memories and feelings, **never the lane arithmetic**.
  Since 2026-10-02 (lane B) also **feelings over weeks** (`feeling-weeks.ts`; a few
  hundred characters): counts by core per seven-day window for four weeks, mine and the
  owner's apart, what changed (the last two weeks against the two before), how many were
  recorded looking back (per core), and the ids it rests on — handed like the rest, so the entry and
  the page can cite them. Counted from stored feelings (written at the time or recorded
  later), never text; not a dream's feeling-now, nor one on what a dream or a reflection
  wrote; null on a month with none. And **unmarked** — at most `UNMARKED` (24 since
  2026-10-20, Mike's go, lightly held, an experiment; was 5) memories
  nobody has marked that the work lane counts as a project's work only for want of a
  mark (`self/work.ts#isWorkMemory`: a fact, entity or place written in a directory, or a
  skill — since 2026-10-11; not a journal copy), the most likely personal first
  (`dream/unmarked.ts`: a feeling recorded 2, another person named — from the store's
  person memories and person cards — 2, a word of life outside the work 1, an entity 1,
  the owner's name 1), then the most used, then the oldest, rotated so the last three
  nights' offers wait behind the rest — offered to be marked by meaning. They keep a room
  of their own (2026-10-11): on a night the plain fit leaves one waiting or a bare id, what
  they cost as lines is held back from the shared room, so a full night shows each at least as
  a line; any other night is fitted as before. With `dream.REFLECT_ROOM_ORDER` (on) that
  reserve is not bounded by the room either (2026-10-24, D1), like the long view's lines —
  past the room it is lines only, at most `unmarkedOfferCap()` (UNMARKED × (OVERHEAD + 1.5 ×
  LINE_BYTES), 10,080 characters; review of #619);
  off, it never goes past the room there is (#383). Its row always records the offer:
  `detail.unmarked` (the ids, `[]` too) from `begin`, carried through `finish`, which adds
  `detail.unmarkedMarked` (the offered ids it marked, across finishes) and
  `counts.unmarkedOffered` / `counts.unmarkedMarked`. A writer's mark is never
  offered, nor one written in a folder the host's setting has off or paused (`begin`'s
  `folderOn`, review of #558: the MCP server reads it as `lifecycle.ts#chapterExports`
  does; a setting that will not read offers none from a folder). A reflection's own later feelings are counted but never make a change. Three questions, rotated so consecutive nights share none (the dream question only
  after a dream). **In parts, not cut** (2026-09-28): a bundle longer than
  `RESULT_CHARS` (the tool result's ceiling is about 25k tokens) comes as part 1 of N —
  everything but the long lists, which go on in order as far as the room allows — and
  the result says so; phase `part` hands the rest, `PART_CHARS` at a time, each memory
  as it reads now (one gone since is said to be gone). The parts' ids are kept on the
  row. **Fitted** (2026-09-28, build B; `fit/`): the WHOLE core, every core candidate (since
  2026-10-24 at most `CANDIDATES`, part of them rotated, the rest counted: R1) and
  every memory of the last few days are handed (they were the 20, 12 and 12 most felt),
  plus a page of the most strongly felt with its full count (`feltOf`); the fitter gives
  the most felt their whole text (up to `DETAIL_CHARS`), a line to the rest, an id alone
  past that, each with its whole length (`chars`). The chapters come as entries of the
  last few days, a line each, the most important whole. How the room was spent is on the
  row (`detail.fit`) and in the bundle (`shownAs`).
- `finish` takes an entry, what it cites, and optionally a page, a share, feelings,
  about marks and trait nudges, each on its own. Everything it names must be something it was shown and
  still standing.
  - **It may be called again** the same calendar day on the same reflection (2026-09-28):
    a second call supplies the parts the first refused or left out without re-minting
    the entry, and may replace the share while it has not been told or carried. The
    limits count across both. Every part not written names its rule and what tripped
    it, and the result says it can be sent again (`retry`).
  - **Its own line** (`line`, NL1, 2026-10-30, lightly held) is one or two whole sentences,
    at most `OWN_LINE_BYTES` (300) UTF-8 bytes, for whoever wakes tomorrow: what stays
    from the night that the page doesn't say, told as what happened. It's kept on the
    row's `detail.line`: absent when never sent, `""` when left empty. It's never cut:
    past its room, or refused by the credential scan, it comes back once, and a second
    time it stays empty for the night. It takes no cites, so a "nothing much" night may
    keep one. `recall "last night"` and a reflection read by id show it; nothing in the
    wake does until WK2. It's written from what the reflection may read and shown under
    the entry's folder rule, with the entry's gaps (`NOTES.md`, 2026-10-30), and removing
    a memory empties it wherever the entry is redacted
    (`store/owner-op-seam.ts#redactReflections`).
  - **An insight cites real memories.** An entry that cites something becomes a memory,
    source `reflection`, titled "Reflected: …". **A night that cites nothing is "nothing
    much"** — a normal outcome: the entry stays on the record, and nothing else is
    written or shared.
  - **The page** is rewritten whole through `Self#revisePage` — BY `reflection`
    (2026-09-28: it wrote as `writer` until then; the writer and the reflection are two
    jobs and the version history tells them apart), with a reason naming the
    reflection and its dream — from what it
    cites — meant to rest on at least one core memory when there is a core (a page that
    cites none is written with a note, since 2026-09-28) — never from a dreamed gist
    (the confidential-memory half of this rule, review of #256, was retired 2026-10-21);
    the old page is context. (The check on a recent gist's
    words was removed 2026-09-28 — NOTES.) With
    the host's `pageWriter.mode: off` the page is not written at all (owner ruling D3); the
    entry and the share still are. It records no page-writer run (that row made the
    retired session-start writer stand down; the writer runs in the same nightly run
    now, first, and keeps its own row). **Held to the page's room** (2026-10-20, Mike's
    go, lightly held, an experiment; self CONTRACT §16, `PAGE_HELD_TO_ROOM`): told the room
    in bytes, the page's bytes now, and that the page stays thin, a reflection whose page
    is past the room (its first such send of the night, whatever the writer did) gets it back
    `past-room` with how far over and "cut, don't add a short version", inside the
    finish's own retry — the entry and every other part stand — and a second finish with
    the page is written, cut or not. A held page it never sends again is kept when the
    nightly process's child returns (`Self#keepHeldPage`), or with no run end (launched
    from a session) at the worker's next boundary once it has settled.
  - **The share** — two or three sentences, citing what it rests on — is offered in the
    hand-back; `told` records `told` on the memories it cites; a later session carries
    an untold one once, and the carry marks it `told` as it hands it over, asking for no
    tool call (2026-11-04, TC1) (Claude Code on a prompt, once the reflecting session ended or went
    quiet; a hookless chat host on its `wake`, where a chat's session, never ended, counts
    ended once it reflected: `sessions.ts#reflectorDone`). A memory promoted on reflection alone is named in the next share.
    A host may hold it (2026-11-13, an experiment; `CounterpartOptions.shares` /
    `sharesPerWeek`, the configuration's `shares` / `sharesPerWeek`, hosted's `createApp`):
    `off` (or a cap of 0), or a cap on shares offered by the reflections dated in the
    `SHARE_WEEK_DAYS` (7) calendar days ending on this night's date, in the store's zone
    (told or not yet: an offered share stays deliverable). Held, the entry and everything
    else are written and nothing is offered (`share: {offered: false, reason: "host-off" |
    "weekly-cap"}`, `detail.shareHeld`, no retry); a `closeNow` is listed as "may be done"
    instead of closing unsaid, and no join is proposed. Nothing changes the self unsaid
    (CONSTITUTION §4, §16): a re-label into me, us or the owner and a core retire are
    deferred, not applied (`deferred-share-held`, `detail.deferred`), and stay to be asked
    again; a keep stands. A share this reflection already offered is not withdrawn. Off,
    no share offered earlier is delivered (`pendingShare`, `carryLine` return nothing); a
    cap still lets an older one through. Absent: on, no cap.
  - **Feelings** are the self's, recorded later (`source: reflection`, `recorded_later`
    = today), and may be stronger than anything felt at the time (at most 5) — on a
    lived memory only: not on a dream's gist or a reflection's own entry (review of #256).
    The same path (`Reflections#laterFeeling`) records an awake session's (below).
  - **Awake, too** (2026-10-02, lane B): `feelAgain` — `note`'s `feelingsNow` — records
    a later feeling from an ordinary session, through the reflection's path and its
    guarantees, plus three: only a memory the session was shown (the door hands the set
    in: what recall surfaced or returned, a write's neighbours; one not shown is refused
    with the way in), at most one awake feeling-now a calendar day per memory
    (`once-a-day`), and labeled — `source: awake`, `recorded_later` = today, carried_by
    "looking back, awake, <date>: …". Mine by default, the owner's when they said so. At
    most `AWAKE_FEELINGS` (5) a call. The core's fast lane reads it only through the
    reflected-feeling door, as a reflection's (`store/feelings.ts#LATER_FEELING_SOURCES`);
    a memory it carries to the core is not named by a share as the reflection's
    (`PromotionRecord.feelingRecordedLaterBy`, review of #317).
  - **About marks** (at most 32 since 2026-10-20, the unmarked offer and eight more; was
    8): `me`, `us`, `owner`, `work`, `world`, each with a why
    (one not given is recorded as "no why given"); a core mark on a dream's gist or a
    reflection's own entry is refused (`work`/`world` stay open on those); one on a
    `skill` is written with a note — a skill never becomes core. With the door open it may re-label either way
    (owner ruling D2 on #256: "it's me reflecting; it may catch labeling bugs"): every
    re-label is recorded in `core_events` with what it was and the reflection's why,
    doctor counts them (and apart, the moves into me/us/owner), and a move into me, us or
    the owner is said in that morning's share — one sentence each up to three, past that
    two by name and the rest in one sentence with their count (2026-10-20), then the way
    back: "say so and I'll mark it back" (review of #558). With the door
    closed only moves toward `work`/`world` are allowed (D1). **The door is the owner's
    switch, not the night's stance** (checked 2026-10-20): it is closed only by
    `counterparts core --reflected-feeling off` (`acceptsReflectedFeeling`; open by
    default). (The nightly run's not-the-owner stance, `OWNER_ENV` "0" from 10-02, never
    gated a mark; it gated threads opened elsewhere out of its write-ups and, until
    2026-10-21, confidential memories out of its bundles. RETIRED 2026-10-21 with the
    yours/guest split: the night run is answered like any session.) **A folder set
    off keeps its work** (review of #558): a memory that is its folder's work, written in
    a folder the host's setting has off or paused (`finish`'s `folderOn`), is refused any
    mark but `work` (`folder-off-work-only`) — shown in another lane or not — since owner,
    us or world would carry it into every folder's wake.
  - **Trait nudges** (folded into v9, 2026-09-27; at most 5): where a memory it was shown
    really shows how I acted, on one of the seven axes (`store/traits.ts`), source
    `reflection` — "where did you act unlike your self page?" is their natural question.
    On a lived memory only, like its feelings; an unknown axis or pole is refused by name.
    **It is shown no balance or totals** — no trait appears in what `begin` hands it
    (only the limit): the arithmetic stays on the dashboard. Nudges feed nothing.
  - Every memory it cites comes back: a reflection return (physics §5.11).
  - **Beliefs** (wave 2 lane C, 2026-10-21; working defaults, the switch
    `schemas.BELIEFS_BIRTH`, on): `begin` hands `beliefs` — the subjects in play, the
    self subject first ("me (and us)", made the first time it is asked for) and then the
    live cards the night's memories name most (`BELIEF_SUBJECTS_SHOWN`), each with its
    strongest beliefs (`BELIEFS_SHOWN_PER_SUBJECT`), their strength and how many
    memories are counted for and against them, a contested one marked — and asks, in
    plain words, that filing beat writing anew. `finish`'s `beliefs`: `filings` count a
    lived memory it was shown for or against a belief it was shown or bore (route `found`
    unless the memory is the owner's words or my choice; one counted before adds
    nothing; at most `LIMITS.beliefFilings` 12; a chapter is not one of them — the
    reflection's memories are `type = memory` only, stricter than `fileSupport` allows); `births` (at most
    `BELIEF_BIRTHS_PER_REFLECTION` 3 across finishes, read off the row's `beliefsBorn`,
    written at each birth) on a subject it was shown, born weak (route `reflection`), its
    statement one line, each lived cite filed as its first support, one close to a live
    belief on the subject (`BELIEF_NEAR_DUPLICATE` 0.6) refused with that belief's id, one
    that is a cite's own words (`BELIEF_PASTED` 0.9) refused; `replaces` only a contested
    belief it was shown on the same subject, citing at least one memory that went against
    it (`contestedBy`, shown so it can be cited), and not with its own claim again;
    `retire` lets a contested belief go through the settle door (the memory that
    contested it holds over it, `corrected`), and a birth's `replaces` does the same for
    the one it says better. `adopt` (lane C3) takes a candidate tonight's dream proposed
    (shown as `beliefs.candidates`), born weak by the route `dream`, its lived sources its
    first support, its subject and words the reflection's to sharpen, the candidate's id in
    its meta (`fromCandidate`); what is not adopted is let go as a finish that sent
    `beliefs` closes (one tried and refused stays open for the next finish, and all stay
    open after a finish that sent none), each fate kept on the row
    (`candidatesDecided`), so no later finish or reflection of the dream adopts it again;
    and an adopted belief stays when the dream is undone (it was decided awake). **[M]** a belief's id is never in `shown`: it cannot be cited,
    felt or marked; filings and births take only memories it was shown and lived. Off:
    no beliefs shown or asked for, and what is sent is refused `beliefs-off`; the bundle
    carries no `beliefs` key and no `beliefFilings` limit, as before beliefs. The section
    is held to `BELIEF_SHARE` of the room, round-robin — the subject showing the most
    gives up its weakest to `more`, each keeping `BELIEFS_KEPT_PER_SUBJECT` while that is
    enough, me and us the last — each statement shown to `BELIEF_SHOWN_CHARS`.
  - **Stale open threads, proposed closed** (2026-10-16, #489 D; a lightly held default):
    `begin` hands at most `STALE_OPEN` (5) memories still flagged `unresolved` and
    untouched for `STALE_OPEN_DAYS` (4) lived days (`staleOpen`, rotated like the
    unmarked offer). `finish`'s `close` may name the ones that look done; the share asks
    the owner, and the reflect tool's phase `close` clears the flag on the owner's yes.
    Since 2026-10-20 (an experiment, decided with Mike): `finish`'s `closeNow` closes the
    ones a memory plainly shows finished, each with a why (and ideally the memory that
    shows it), kept on the memory (`threadClosedBy`) and the row (`detail.selfClosed`);
    the share names them and says how to undo, and the reflect tool's phase `reopen` puts
    one back on the owner's no, from the thread's id alone (the reflection is the one
    `threadClosedBy` names), in any session. Asked and closed together keep to `STALE_OPEN` a night.
    **[M]** a proposal or a self-close is only an id from that list; a self-close needs a
    why, keeps `closeThread`'s checks, and lands only with the share that says it (none
    once the share was told or carried); `close` closes only ids the reflection proposed,
    and `reopen` reopens only ids it closed itself, both with `closeThread`'s checks; a
    thread the owner reopened is never closed by a reflection again, only asked about.
    A self-close, its `reopen`, `close` and the night's write-ups reach a thread from any
    folder (the self-close since Mike's 2026-10-20 exception; the rest since the
    yours/guest split was removed, 2026-10-21).
  - **Rules and facts that hold until something** (FL3, 2026-12-16, lightly held; switch
    `remember.HOLDS_UNTIL`, off by default): `begin`'s `holdsOpen` holds at most `HOLDS_OPEN`
    (6) live, not settled-over memories written before today whose `holdsUntil` is free text
    (no version, pull request or date: those are the write's hint's and the reminder's), not
    already marked, oldest first, rotated like `settlesOpen`; its prompt line is there only
    when some are offered. **[M]** their ids go in `finish`'s `close` only (no new field):
    each is marked "may have happened" on one store meta row (`holds.mayHaveEnded`, its
    date), nothing on the memory changes, nothing rides in the share, and a marked one is
    not offered again. `closeNow` refuses them (`not-offered`).
  - **Core questions that waited a week** (2026-10-20, an experiment, Mike's go: "i agree
    with your recs, lightly held, lets try it and see how it goes"; `core-ask.ts`): `begin`'s
    `reconsidering` holds only the core memories flagged "being reconsidered"
    `CORE_WAITING_DAYS` (7) lived days ago or more with no decision since — the waking
    session has the first week — at most `CORE_ASK_MAX` (3), the least recently offered
    first (`detail.coreOffered`, the last 10 reflections), then the longest waiting; each with
    `waited` and, when it is in an unsettled pair, `pair` (the other memory, shown too).
    They are placed first in the room. The prompt asks for a keep or retire with a why
    where it is plain and to leave the rest; a pair that is plain may be settled with the
    phase `settle` AFTER the retire, since a core memory is not settled over
    (`core-takes-pressure`). `finish`'s `core` decisions (at most `LIMITS.core`, 5, any core
    memory it was shown, as before) are kept on the row (`detail.coreDecided`, with why;
    `counts.coreKept`/`coreRetired`) and said in ONE generated share line (`coreLine`) with
    the way back; the hand-back and the carried line tell the session how. **The way back
    from a retire** is an awake keep (`remember`'s core keep, or `counterparts core
    --reaffirm`): `sleep/core-standing.ts#keepCore` restores a memory whose latest word on
    the core is a reflection's retire (`restored`); a retire by the owner or by me awake
    stays sticky for me, and one made on top of a reflection's (`confirmed`) counts as
    theirs; the owner's keep restores any retire (review of #542). **[M]** a reflection may
    not restore. Doctor's Reflection line counts the
    core memories that have waited.
- Guarantees: **[M]** at most one reflection a calendar day; **[M]** it can cite, feel or
  mark only what it was shown; **[M]** nothing under observer; **[M]** a reflection is
  not undone with its dream (it was lived); **[M]** what a dream or a reflection wrote
  earns no return by being cited; **[M]** its hand-back carries the mark, so
  the share is told in the session's own words, not captured from the tool's; **[M]**
  the owner's removal redacts a reflection that was shown, cited or quotes the memory.
- **The look-back** (A, 2026-12-04, `look-back.ts`; an experiment, the host's `"lookBack":
  true`, default off). **[M]** Off, the bundle, its instructions and the row are as before:
  no `lookBack` key, no reserve words. **[M]** On, a night is a look-back night when none of
  the last `EVERY − 1` reflections offered one; then at most `OFFER` live memories it may see,
  older than `MIN_AGE_DAYS` lived days, not core, not cited by the page's trace, nominated as
  a story or marked me or us, sampled (nominated first, one offered on the last `REST`
  look-back nights behind, an order seeded by the reflection's id) — never a set-down record,
  a dreamed row, a protected or denied (held) one, or one closed to the night by its folder —
  are shown as
  `## lookBack` lines and added to `shown`, so they may be cited, felt and put on the page.
  **[M]** Being shown is not a use, and neither is opening one by id in the night child (it
  captures no turns, so no credit pass judges its calls). **[M]** The row keeps `detail.lookBack`: `offered` at
  begin; at finish `taken` (offered ids the page written by this finish cites) and `felt`
  (offered ids felt now), across finishes. **[A]** A feeling recorded now replaces the
  memory's weight (`feeling_peak` is the latest recording's), lower as well as higher; the
  words say so and call leaving one unfelt the ordinary case. **[A]** Every night while on,
  the page line says what day's end left free for a story (`self/stories.ts#STORY_RESERVE`);
  the look-back's ask says room is held for a story only when some is (held and at least
  `STORY_RESERVE_MIN_FREE` free).
- **A gist takes the writer's three fields** (v12, 2026-10-03): `occurredOn`, `saidBy`,
  `status`, read loose-first — **[M]** one that cannot be read is left off with a note and
  the gist is written; nothing is defaulted. A merge takes none; the store carries each
  original's to the merged memory (`store/` guarantee 26; since 2026-10-11 by
  `Store#carryInto`, the originals staying live).

## 6. Scars honored

**§2.4** (every refusal named; a dream that changed nothing says so) · **§2.6** (every
tool claim mechanized) · **§2.16** (the tool carries an admission test and negative
examples) · **§2.19** (every change enumerable: `counterparts dream --show`) · **G11**
(this system's own words never enter capture).

## 7. Open questions

1. The run starts on its own now (`auto`, 2026-09-28). Watch for runs cut off by short
   sessions (`dream --list` shows `begun` rows; doctor names one begun and not
   journaled) and for writer and reflection overwriting each other's page — the owner
   compares page versions after a few days, and may decide the reflection stops writing
   the page.
2. Should a gist that proves true awake be promoted out of `dreamed` provenance?
   Related, D6 (owner ruling on #256): **CLOSED by Mike, 2026-10-11, lightly held** — a
   gist keeps a personal mark (me, us, owner) chosen by `inheritFrom`'s "personal wins"
   rule over its sources, and reaches the core only the ordinary way, by awake recurrence
   (a dream cannot replay it, a reflection cannot feel it or mark it about me, its claim
   is capped). No special rule: `sleep/consolidate.ts#aboutMe` refuses nothing by
   `source`. The provenance question above stays open. Measured at the review of
   #403, under today's tunables: no lane is met by a gist even awake. Thirty days of
   awake returns leave it at strength ~0.29, under the slow lane's 0.5 floor (its claim
   stays at the cap, the repetition arm is 0 for `self`/`person` and stays under 0.5
   for the rest, consolidation is for legacy rows only), and the fast lane needs a
   feeling, which every door refuses on a gist. So today the mark changes the wake
   lane a gist sits in (work or Nearby), not its way to the core. The question above
   is the only road there. **Since 2026-10-11 (Group 3 parts A and B) a FOLD has the
   ordinary road**: the slow floor became "within reach", a fold starts at its parts'
   strength (≤ 0.6), and its parts are in its slot. Its recurrence is what came back
   AFTER it was folded (decided by random-06, 2026-10-11, lightly held): its own uses and
   its parts' later uses count, the parts' births and earlier uses do not; no minimum
   count of its own uses beyond the slow lane's anchor. And it is `me`/`us` only when
   most of its parts are (`store/marks.ts#foldMarkFrom`), so a work fold with one `us`
   part is not a core candidate. The builder's first measure (10-11) had a personal fold
   meet the slow lane after ONE awake use, on its parts' births; that lever is closed.
   An insight gist still has no road (its claim stays at the cap).
3. Should dream links be stored differently from Hebbian links (a marker, a hop
   weight)? A session designing association with the owner may decide; today they are
   ordinary edges at `LINK_WEIGHT`. Since 2026-09-28 (association build 1) that is 0.1,
   about one co-activation, written through `Associate.propose`: live endpoints, the
   pinned freeze, raised from the decayed weight, and ONLY WHERE THERE IS ROOM — a
   proposal never evicts or scales down what waking use learned. A `link` with no room
   is refused `no-room`; a gist keeps its first-named ties that fit and records which
   landed. The dream row always counts `gistLinks`, `linkNoRoom`, `linkFrozen`,
   `linkFailed` (associate NOTES §13).

## The night's fence (2026-10-30, `slices.ts`)

A folder the host's setting says doesn't export (`off`, `paused`, `observer`, or under one) is closed to
the night, read fresh at the door of each `dream` and `reflect` call and each recall by a night reader (a
child of the run, a session with a dream or reflection begun or holding day's end's claim): its memories
and chapters are in no bundle, block or ask, come back from no recall however it is put, and can't go into
a merge, gist or fold. A night row whose originals include one reads as closed. The tagging ask lists no
tag or card only closed rows carry, and no closed row under a card; a day summary citing a closed row
isn't in the reflection's timeline; a handoff left in a closed folder isn't an open loop on the night's mind. No setting file closes nothing. It writes nothing and removes nothing:
stored rows, merges already made, and an ordinary session's recall are as they were. A session reads as the
night while its run is alive: a dream or reflection it left behind, quiet past `ABANDONED_AFTER_MS`, doesn't
fence it. A reflection stays under way past `finish` while a part sent back hasn't been sent again and
`finish` would still take it; quiet that long from its last finish, it lets go the same way.

**What the fence promises:** a night run, scheduled or caught up, is fenced for all of it: its children carry the
mark. A dream or reflection a person starts in a session is fenced only during its own steps, as above. Before and
after them that session's recall is ordinary, and `self_page` takes its words throughout, so there the fence is a
strong default and not a guarantee.

**A setting file that won't read holds the night:** every folder would read as closed, and a page or dream
from what's left would be thin and silent. `launch`, `writer`, `begin` and `tags` (and the reflection's
`launch` and `begin`) refuse `folder-setting-unreadable`, nothing is claimed or begun, the nightly run ends
`could-not-start` (`folder-setting`) with no child asked, and doctor is red (`night-held`) until it's fixed.

**The wake's shape (WK2, 2026-10-30, `self.WAKE_SHAPE`, off by default):** with it on, the wake's night line names a night's dream and
reflection by title, and carries the night's own line (`detail.line`), where `dream/night-line.ts` otherwise gives ids and counts and
never a title. Mike's approved shape, so a deliberate change to what this module lets a session read. The journal and the entry stay out. A
dream or reflection from a folder this reader may not read (the rule `recall "last night"` applies) goes by no title and leaves no line.
The night's own line is told once per wake (WK3, 2026-11-09): a sentence of it the page or day's end already says is dropped, and the same
line two mornings running is a clause. "Under way" is said only while today's dream is not journaled: a journaled dream with the run still
going reads as the dream, then "the reflection is under way" (`night-line.ts`, on every road).
