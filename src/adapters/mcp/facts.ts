/**
 * FACTS MODE — `recall` with `mode: "facts"` (Release B of deliberate recall,
 * 2026-10-03; design `~/counterparts-notes/2026-10-03-deliberate-recall-
 * design.md`, held lightly and revisited after a few days of use).
 *
 * A question asked on purpose gets EVERY memory it matches, by any of four
 * ways, ranked by how strongly it matched:
 *
 *   - **words** — every memory sharing a content word with the question (the
 *     token index, every hit: `store.search` with a limit of the word's own
 *     document count), each word weighted by its rarity (`cues.ts#
 *     informativeness`); the score is the share of the question's rarity a
 *     memory holds, shaded by how much of it (BM25 within the word). Since
 *     2026-10-19 (an experiment, the same one ambient recall runs — check
 *     ~10-22): words sharing a stem are one word ("bake", "baking"; the index
 *     is stemmed, `store/stem.ts`), and a word's rarity is scaled by how
 *     everyday the embedder's table says it is (`cues.ts#everydayFactor`);
 *   - **meaning** — the `FACTS_MEANING_CAP` nearest by the question's
 *     embedding, above the floor ambient recall uses for this embedder
 *     (`recall/tunables.ts#semanticTuning`, inline path);
 *   - **subjects** — every memory linked to an entity card the question names
 *     (`schemas#subjectsIn` → `store.memoriesNaming`, the v12 links), weighted
 *     by how rare the card is;
 *   - **time** — a window the question names (`recall/time-ask.ts`) FILTERS:
 *     only memories inside it, by when the thing happened (`occurred_on`) or,
 *     with no event date, when it was learned (and the line says which), plus a
 *     count of the matches outside it, and after the results its best few
 *     matches from BEFORE it, labeled (TW1, 2026-12-02; `FACTS_FROM_BEFORE_SIZE`,
 *     `beforeWindow`, `beforeLines`). A window that reaches past today ("next
 *     week", "between 12 and 18 October" asked on the 11th), or is today alone,
 *     also takes a memory whose REMINDER date (`event_date`) falls in its days
 *     as asked (unstretched), from today on (2026-11-13, the wren findings' P5,
 *     lightly held; `dueIn`): a repeat by its next occurrence there, the way
 *     the wake's "Coming up" counts it, one closed as done skipped for the
 *     next; a one-off marked done whose date is today, or due today and said
 *     done by a newer memory (`happenedAlready`, fenced to this folder as the
 *     wake's own read), is not still to come; nor an earlier version of a
 *     `changed` pair (a reminder moved). Its line says `due <date> (in the
 *     window by this date)`. A window wholly in the past or otherwise ending
 *     today ("this week"), an open-ended one ("after 7/22"), an anchor, a
 *     clock time and a soft word read no reminder dates. A window that starts
 *     today or later and runs past it ("next week", "tomorrow", "the coming
 *     week") FILTERS ONLY WHAT CARRIES A DATE (review of #815): a match with no
 *     event date and no reminder date stays, after the matches inside it, so
 *     "dinner with Sam next week" still finds the undated "dinner with Sam next
 *     Thursday"; asked as only time, it lists by date, soonest first. Asked
 *     with topic words, the reminders due in the window that the words and
 *     the meaning did not reach follow the page as "also due in this window"
 *     (2026-11-13, after #815; `alsoDueLines`): by date, a title each, one
 *     line per memory (a daily or weekly repeat by its first occurrence in
 *     the window), day-dated ones first by date then month and range ones (a
 *     month reads "due in October"), never a match on any page or a
 *     near-duplicate left out (review of #817), at most `FACTS_ALSO_DUE_SIZE`
 *     and "+K more", page 1 only,
 *     never counted, never in the answer's ids, never credited, the first
 *     thing dropped when the answer runs out of room. A question that is only time ("what
 *     happened last week?") answers with everything in the window. An event
 *     anchor ("around the cut-over") is resolved by searching the phrase and
 *     taking the top match's date, shown in the header; "the last session" is
 *     the session the wake's "Last here" names (else the newest here), and its
 *     own rows lead.
 *
 * WHERE A TIME STOPS FILTERING (P1, 2026-12-10, from the BEAM loss read;
 * lightly held, revisit after the re-run): a window that holds at most
 * `FACTS_THIN_INSIDE` match with `FACTS_THIN_OUTSIDE` or more outside, or a
 * bare clock (`TimeAsk.bareClock`, read as today) that holds none with any
 * outside, filters nothing: its matches lead and the rest follow by match, the
 * header says so, and a line marks where the window's own end. A time in a
 * question about the time between two things comes back soft from
 * `readTimeAsk` (`INTERVAL_ASK`) and ranks as a soft word does.
 *
 * NEARER THE EDGE (HR2, 2026-12-10, from the OM10 HaluMem loss read; lightly
 * held, revisit after the answer-only run): an open end ("after D", "since
 * D") keeps the before-block's picks and adds up to `FACTS_FROM_BEFORE_OPEN_SIZE`
 * by a blend of match and nearness to the window's edge; inside "as of D",
 * among matches within `FACTS_EDGE_LEAD` of the best, the one nearest D leads
 * (order only); a stated time that ends before the store's first dated day
 * and holds nothing says so and shows its best few outside it
 * (`fromBefore.early`).
 *
 * A PAST TIME FILTERS, A TIME STILL TO COME ORDERS (2026-12-26, lightly held):
 * a window that starts today or later has what is dated or due then as its
 * results, and the best `FACTS_FROM_BEFORE_OPEN_SIZE` of what was told before it
 * after them, labelled as not dated then (`fromBefore.ahead`). "Tonight" asked
 * forward is today's plan, not a filter by the clock. "Last time" with a topic
 * leads with that session's rows and filters nothing; "the last time I …" is no
 * time at all (`LAST_TIME_IT`).
 *
 * A memory matched several ways scores the sum, so it ranks higher; recency
 * only breaks ties. Nothing here calls `Recall.build()` — this is its own
 * path, with its own pool and its own ranking, and tuning ambient recall does
 * not move it (nor the reverse).
 *
 * REBUILT HERE, not inherited from the ambient path: a chapter and its own
 * copy are one result (the chapter); a near-duplicate of a result already
 * kept is left out (`NEAR_DUPLICATE`, token overlap; line overlap when one
 * holds a list or a table, `alike`); the self page and the
 * handoffs are never results; a chapter is labeled journal.
 *
 * FOLDING. Each result is the CURRENT version of a fact. Earlier versions are
 * folded under it: in-place revisions (`versions` rows whose words differ)
 * and memories it settled as `changed` (a contradiction pair) — an earlier
 * one that matched brings its current one in as the result. Corrected
 * versions (they were wrong) are never results — archived, they are out of
 * the word index — but are named under the memory that corrected them, up to
 * `FACTS_CORRECTED_SHOWN` with a count for the rest, each labeled "corrected
 * (was wrong)" with its id, so one a wrong correction archived can still be
 * opened (2026-10-09). An `open` pair says "disagrees with", an unsettled
 * older one "may be out of date".
 *
 * FADED. A matched memory BELOW REACH (physics `REACH`, 2026-10-10 — the line
 * ambient recall leaves out; `hasFaded`, the rule meaning mode uses too) is
 * ranked WITH the live matches, by how strongly it matched, with its body,
 * and labeled faded; the header counts how many of the matches are faded.
 * Journal chapters and schemas never fade here. Being shown strengthens
 * nothing; opening it by id, or quoting the words shown, credits it as for
 * any result, which brings it back. Forgetting lives in the ambient channels
 * (turn recall, spreading, the wake); this effortful door reaches weak traces.
 *
 * Revised by b2+f8, 2026-10-10, from Mike's 2026-10-03 ruling (faded matches
 * listed after the main results as title lines), lightly held. Why: the
 * benchmark dropped 15 (multi-session counts one item short — the missing
 * item was a faded title line past the pages read); inline-with-bodies
 * recovered it with no single-fact cost (bench R2-2,
 * ~/counterparts-bench/TUNING-LOG.md). Fallback if faded matches are ever
 * seen crowding fresh ones on a live store: variant (a″), a mild fade-scaled
 * penalty on the ORDER only (score × (1 − 0.3 × (1 − strength/REACH))).
 *
 * THE ANSWER (what `renderFacts` writes; the server ships it as `answer`):
 *
 *   12 match · showing 10 · 2 more → page 2 · 3 of them faded
 *   time: last week → 09-21..09-27, stretched 2 days each side · 4 more match outside it
 *   about: Han
 *   may not be everything: meaning search hit its cap (100) · 3 weak matches not shown
 *
 *   1. Gym moved to 6am · mem_… · words, subject
 *      you said · done · happened Mon 09-28
 *        (no `occurred_on` and a reminder date: `· due Thu 10-15`, a repeat's
 *        next occurrence with `, every Tuesday`; both, and they differ:
 *        `· happened Mon 10-05 · due Thu 10-15`; neither: `· no event date`)
 *      learned 09-28 in ~/counterparts · session a1b2c3d4 · CURRENT
 *        (with another result on the same day: `learned 09-28 14:05 …`)
 *      earlier: "gym at 7" (learned 09-12), changed 09-28 · mem_…
 *        (a part a dream fold gathered is not replaced: `part: "no shellfish,
 *        ever" (learned 11-02), folded in 11-10 · mem_…`; shown on its own
 *        it reads `folded into mem_…`, not `earlier — now`; 2026-11-14)
 *      corrected (was wrong): "gym on Tuesdays" (learned 09-10), corrected 09-11 · mem_…
 *      <the body whole up to 700 characters, else a 700-character excerpt;
 *       a journal chapter 300 (`FACTS_WHOLE_CHARS`, LC1)>
 *
 *   2. Old gym schedule · mem_… · words · faded: weak, below reach
 *      …its lines and body, as for any result
 *
 *   next 20, titles only (open any by id):
 *   11. Gym bag left at the office · mem_… · 09-14
 *   12. earlier (now a later version): Gym at 7 · mem_… · 08-02
 *   …one line each for the next matches, by rank (`FACTS_TAIL_SIZE`,
 *   2026-10-20, from the benchmark loss read; helps real recall too; lightly
 *   held, revisit): shown, never credited, gated as the bodies are (a
 *   settled-over one shown on its own carries `earlier (now …)`); titles cut
 *   at 80 (`FACTS_TAIL_TITLE_CHARS`, LC1). When the answer runs out of room
 *   the excerpts step back from 700 to 300 first (LC1), then the blocks go
 *   (also due, before the window, this tail), then excerpts are cut shorter
 *
 * A SOFT time word ("lately", "recently", "these days", "nowadays"; since
 * 2026-10-20, from the benchmark loss read; helps real recall too; lightly
 * held, revisit) filters nothing when the question asks anything
 * else: the past week's matches rank first (`FACTS_SOFT_RECENT_BONUS`) and
 * the header says "nothing filtered by date". Only time ("what happened
 * lately?") keeps the past week as a filter.
 *
 * The header counts DISTINCT facts (folded versions are not counted apart).
 * "may not be everything" is said only when a cap cut or a weak tail was left
 * out, with the reason. `page: N` pages in a stable order. Unknown fields say
 * so ("speaker unknown"): most rows predate v12. The whole answer stays under
 * `RECALL_RESULT_CHARS`, but for the line under a summary: the folded memory
 * in it that matched best, `earlier part of this (learned …): "…"`
 * (`facts-part.ts`, 2026-12-22), in a room of its own (`FACTS_PARTS_SHARE`).
 *
 * Pure: reads only, writes nothing — the console's `ask` runs it on a
 * read-only store. NO MODEL CALL.
 */
import { BROUGHT_BACK_EVENT, saidAgainOn } from "../../core/bring-back.js";
import type { Counterpart } from "../../core/counterpart.js";
import { sessionsHere } from "../../core/coverage/index.js";
import { happenedAlready } from "../../core/counterpart-wake-news.js";
import { chaptersOf } from "../../core/handoff/last-here.js";

import {
  OPEN_END,
  OPEN_START,
  earlierMark, EARLIER_ERASED,
  everydayFactor,
  labelHead,
  isFoldPair,
  informativeness,
  localKey,
  readTimeAsk,
  semanticTuning,
} from "../../core/recall/index.js";
import type { DayWindow, FeelingWhose, SemanticSource, TimeAsk } from "../../core/recall/index.js";
import { STOPWORDS } from "../../core/recall/reference.js";
import { owedOf, recurringWindowAt, withTunables } from "../../core/prospective/index.js";
import { PLAN_STATUSES, statusOf, stemTerm, tokenize } from "../../core/store/index.js";
import type { ContradictionRow, ReadOnlyStore, RecallRow, SameLink } from "../../core/store/index.js";
import { addDays, calendarOverlaps, daysBetween, localDate, localTime, occurrenceBetween, parseCalendarDate, readableMonth, readableRecurrence, readLooseDate } from "../../core/time.js";
import type { Recurrence } from "../../core/time.js";
import { updatedDay } from "../../core/updated.js";
import { dateLeftOnOf, holdsUntilOf, UNBOUND_SESSION } from "../../core/types.js";
import { holdsMayHaveEnded } from "../../core/close-hint.js";
import { holdsUntilDate } from "../../core/remember/proposals.js";
import {
  RECALL_EXCERPT_CHARS,
  RECALL_MAX_IDS,
  RECALL_RESULT_CHARS,
  cutExcerpt,
  refocus,
  focusWithRequest,
  hasFaded,
  nightlyMade,
  provenanceParts,
  requestLeftOut,
  shownTitle,
} from "./deliberate.js";
import type { ExcerptFocus, FocusedExcerpt } from "./deliberate.js";
import { partFinder, partTail } from "./facts-part.js";
import type { FoldPart, PartFacts } from "./facts-part.js";
import { REQUEST_CHARS, flattenKeepingBreaks, leftOut, mostShown, unbroken } from "../../core/excerpt.js";
import { isTold } from "../../core/told.js";
import { MENTION_CUT_REVISE_REASON, pendingKeys, shownBody } from "../../core/self/mentions.js";
import { TITLE_CUT_REASON, TITLE_RESTORE_REASON } from "../../core/self/deleted-titles.js";
import { readerNoteLine } from "../../core/reader-note.js";
import { CODEX_HOST, CODEX_HOST_NAME } from "../hosts.js";

// ── the working defaults (held lightly; revisit after a few days of use) ────

/** Results on one page. The design's judgment call; tune at the revisit. */
export const FACTS_PAGE_SIZE = 10;
/** The meaning search's cap: the only one of the four ways that is capped. */
export const FACTS_MEANING_CAP = 100;
/**
 * WEAK: a match scoring below this share of the best match's score is left
 * out, and counted ("3 weak matches not shown"). Not applied to a question
 * that is only a time window, where every row in it matched the same way.
 */
export const FACTS_WEAK_FRACTION = 0.2;
/**
 * What the lines under a page's summaries (`facts-part.ts`) may add to it, as a
 * share of the page without them (2026-12-22, lightly held). The page picks its
 * own step first and never gives up a word for one: a line that doesn't fit is
 * left out whole. The first always has its place, on a short page too.
 */
export const FACTS_PARTS_SHARE = 0.18;
/** Earlier versions shown under a result; the rest are counted. */
export const FACTS_EARLIER_SHOWN = 2;
/**
 * Corrected versions named under a result; the rest are counted. One more than
 * the earlier ones: an earlier (`changed`) memory is still live, so a question's
 * words reach it and fold it under its current one, while a corrected one is
 * archived and out of the word index — this line is its only way in from a
 * question (2026-10-09).
 */
export const FACTS_CORRECTED_SHOWN = 3;
/** Overlap at or above which two results are near-duplicates (the gate's `NEAR_DUPLICATE`; `alike`). */
export const FACTS_NEAR_DUPLICATE = 0.85;
/** How many older open reminders a list of what is due by a day names: what `recall` with ids takes at once. */
export const FACTS_OLDER_IDS = 10;
/** How far an event anchor's window reaches each side of its date. */
export const FACTS_ANCHOR_DAYS = 2;

/**
 * THE TITLE TAIL (2026-10-20, from the benchmark loss read; helps real recall
 * too; lightly held, revisit ~10-27). After a page's bodies, the next matches
 * in rank order as one line each — title · id · date — so a memory ranked 11th
 * to 30th is in sight and can be opened by id without paging. The loss read's
 * biggest miss: the memory existed and never reached the answerer, buried
 * among 50–100 matches and lacking the question's category word ("What pet
 * does Caroline have?": the guinea pig 29th of 51). A real session's Claude
 * does not page either. The step-0 replay on the bench stores: on 21 of the 50
 * RECALL losses the needed memory sat inside this tail on some call where its
 * body never showed. A listed line is not a result: it credits nothing, it is
 * not in the answer's `ids`, the seen set or the quotable record; opening it
 * by id credits it as any open does. The size and the wording are for Mike's
 * review.
 */
export const FACTS_TAIL_SIZE = 20;
/**
 * A tail line's title, cut here (2026-10-20, from the benchmark loss read;
 * helps real recall too; lightly held, revisit; Mike's review). 48 until
 * LC1 (2026-12-10, the LoCoMo round): 60 of 323 live questions were followed
 * by opening a row from this list, so it is read and chosen from, and a title
 * cut at 48 often lost the part that told rows apart. At 80, 20 lines run
 * about 2 KB with an id and a date (median +381 characters an answer).
 */
export const FACTS_TAIL_TITLE_CHARS = 80;

/**
 * A RESULT SHOWN WHOLE UP TO HERE (LC1, 2026-12-10, from the LoCoMo round;
 * lightly held, revisit): a memory in the page's results (and in the window's
 * best from before it) shows its words whole up to this many characters, a
 * longer one an excerpt this long. A journal chapter keeps
 * `RECALL_EXCERPT_CHARS` (300): it is a day's account, read by id. Measured on
 * the live transcripts: a memory cut at 300 was opened afterwards about three
 * times as often as one shown whole (301 to 700: 4.4%, 300 or under: 1.6%),
 * and one question in ten opened only memories a 700 cut shows whole. Costs a
 * median 1,540 characters an answer. When the answer would pass
 * `RECALL_RESULT_CHARS`, every excerpt steps back to 300 (today's, the
 * question's part kept as QX1 keeps it) BEFORE any block (also due, before
 * the window, the title tail) is dropped: measured, 5 of 300 live answers
 * step back and none loses a block.
 */
export const FACTS_WHOLE_CHARS = 700;

/**
 * THE STEPS BETWEEN 700 AND 300 (2026-12-22). Finishing sentences and saying
 * what is left out makes an answer longer, and on real questions that alone
 * pushed three in ten from 700 straight to 300. These hold most of them, inside
 * the same `RECALL_RESULT_CHARS`.
 */
export const FACTS_MIDDLE_CHARS: readonly number[] = [600, 500];

/**
 * A memory that would leave out fewer characters than this is shown whole,
 * while the answer fits that way (2026-12-22): the note costs most of a
 * sentence itself, and a memory's end is where a condition often is.
 */
export const FACTS_FILL_CHARS = 300;

/**
 * How many reminders "also due in this window" lists, by date, before saying
 * how many more (2026-11-13): the wake's "Coming up" lists about as many. One
 * line per memory, so a daily repeat is one line, not seven.
 */
export const FACTS_ALSO_DUE_SIZE = 10;

/** A title in that list, cut here: as long as the tail's since LC1 (48 before), since the title is all it shows (a reminder's day and hour live there). */
export const FACTS_ALSO_DUE_TITLE_CHARS = 80;

/**
 * BEFORE THE WINDOW (TW1, 2026-12-02, from the OM-5 HaluMem read; lightly
 * held, revisit after the re-run): a window that filters shows, after its own
 * results, at most this many of its best matches from BEFORE it — those that
 * would have ranked among the top `FACTS_FROM_BEFORE_SIZE` had the window been
 * lifted, so the bar is this many too (`FactsResult.fromBefore`). Three: the bench's
 * forward-looking "after <date>" questions turn on one or two stated
 * preferences, and three bodies cost about what three results cost (some
 * 1.5 KB at 300, up to about 2.7 KB at LC1's 700) inside `RECALL_RESULT_CHARS`, the first thing after "also due" to go
 * when room runs short. One would miss the second of a pair; five would start
 * to read as a second page.
 */
export const FACTS_FROM_BEFORE_SIZE = 3;

/**
 * NEARER THE EDGE, NEARER THE STATE ASKED ABOUT (HR2, 2026-12-10, from the
 * OM10 HaluMem loss read and its review; lightly held, revisit after the
 * answer-only run). A window's edge is where the state a question builds on
 * lives: "as of March" asks for the latest thing known before March's end,
 * and "after the move on the 5th" builds on what was said on the 5th and just
 * before it. How near a day is to an edge (`edgeNearness`): 1 on it, half a
 * month (`FACTS_EDGE_HALF_DAYS`) before it. On the HaluMem replay the half
 * life barely mattered (7, 14, 30 and 60 days moved the counts by one or two).
 */
export const FACTS_EDGE_HALF_DAYS = 30;

/**
 * INSIDE "AS OF D" (P-B): among comparable matches, the one nearest D leads,
 * for the ORDER only (`Candidate.lead`), after the weak tail is cut, as the
 * soft word's bonus is. "Comparable" is a margin of this share of the
 * question's best match, the same at every rank: within it, the nearer one
 * leads; a match stronger by more (the profile memory three times as strong as
 * anything near D) still leads. Conservative on purpose: an exact tie already
 * went to the later memory (review of #904), and "as of" still netted -22 on
 * the board, while a margin of a quarter became the one-day reading again (on
 * the replay it moved the top three on 22 of the 63 questions TW1's open start
 * fixed). At a tenth: 6 of those 63 change their first result, and on the 84
 * TW1 broke a memory from day D rises on 45 (in the top three on 28, from 23).
 * Only "as of" / "as at": "by", "before", "until" and "through" keep their order.
 */
export const FACTS_EDGE_LEAD = 0.1;

/**
 * AN OPEN END ("after D", "since D"; P-A2): the before-block keeps TW1's
 * `FACTS_FROM_BEFORE_SIZE` best matches exactly as chosen, then adds matches
 * ranked by a blend of match and nearness to the window's edge, up to this many
 * in all (the review: 3 slots "may need to be 4 or 5"), each above
 * `FACTS_BEFORE_OPEN_BAR` of TW1's bar. Those
 * added are shown at `RECALL_EXCERPT_CHARS` and are the first thing left out
 * when room runs short, before any result steps back from
 * `FACTS_WHOLE_CHARS` (`FactItem.edge`). Every other window (a day, a range,
 * a week, a month, a cutoff) keeps the block as TW1 built it.
 */
export const FACTS_FROM_BEFORE_OPEN_SIZE = 5;
/** The blend for those added: score + this share of the best match anywhere × nearness to the edge. */
export const FACTS_BEFORE_EDGE_WEIGHT = 0.35;
/**
 * The bar for those added: this share of TW1's bar (the window's own third
 * best). On the HaluMem replay it seldom binds (278 of 279 right after/since
 * blocks fill all 5 slots with it or without it; the misses' edge-day
 * evidence reached the block on 26 of 69 with it, 27 without, 15 at the
 * full bar), but on a smaller store it keeps a one-word match out of a
 * window that holds enough strong ones ("Drafted the rollback checklist"
 * under "what was decided about the rollback after 9/21", TW1's own test).
 * Kept on the review of #987, which offered dropping it.
 */
export const FACTS_BEFORE_OPEN_BAR = 0.5;

/** How near a day is to a window's edge, `days` before it: 1 on the edge, ½ at `FACTS_EDGE_HALF_DAYS`. */
export function edgeNearness(days: number): number {
  return 1 / (1 + Math.max(0, days) / FACTS_EDGE_HALF_DAYS);
}

/**
 * SOFT TIME WORDS (2026-10-20, from the benchmark loss read; helps real recall
 * too; lightly held, revisit): with "lately" (`recall/time-ask.ts#SOFT_WORDS`)
 * nothing is filtered by date; a match inside the past week gains this share
 * of the best match's score, for the ORDER only (after the weak tail is cut,
 * so the bar does not move). Mild on purpose: a near tie goes to the recent
 * one, a strong old match still beats a weak recent one.
 */
export const FACTS_SOFT_RECENT_BONUS = 0.25;

/**
 * A WINDOW THAT LEAVES ALMOST NOTHING (P1, 2026-12-10, from the BEAM loss
 * read; lightly held, revisit after the re-run): when a window holds at most
 * `FACTS_THIN_INSIDE` matches and at least `FACTS_THIN_OUTSIDE` match outside
 * it, nothing is filtered by date. The matches are ranked as they would be
 * with no window, those inside it first, and the time line says so. "1 match,
 * 99 outside" on a summary question was a misread window (an anchor on a word
 * that names no event), and a person asked about a time who remembers one
 * thing from it says that, and what else they know. Not for a question that
 * is only time, a window still to come, a cutoff with an open start ("as of",
 * "until", "before": the state then, #904), or the last session; and only for a
 * window the system guessed (an event anchor, a bare clock read as today),
 * never a day, range, week or month the person stated, which keeps its fence
 * and its best few from before it (review of #985 and its fix round: on the
 * BEAM 100K replay it fired on 29 of 99 windowed calls as first built, 21 of
 * them stated days; on anchors and bare clocks only, 6).
 */
export const FACTS_THIN_INSIDE = 1;
/** See `FACTS_THIN_INSIDE`: the fewest matches outside a window before it stops filtering. */
export const FACTS_THIN_OUTSIDE = 10;

/**
 * The journal label, once per answer that shows a chapter (owner ruling
 * 2026-09-04, §I14: a chapter stays recallable and is never presented as a
 * memory; `deliberate.ts#JOURNAL_GLOSS` says the same on the id path).
 */
export const FACTS_JOURNAL_GLOSS =
  "[journal] = a chapter: the first-person account memories were made from, not a memory — outside decay, dedup and the prune, and not a claim about the world the way a memory is.";

/**
 * Words that ask nothing of their own in a question (beyond `reference.ts#STOPWORDS`).
 *
 * The last row (2026-10-19) is how a person asks for a count or a habit: "how
 * many", "how often", "in a typical week". "many" counted as a content word,
 * so it diluted every real match and lifted rows that merely said "many"
 * (bench 2788b940: the Zumba schedule 32nd of 76, 26th without it).
 */
const ASKS_NOTHING = new Set([
  "remember", "remembered", "recall", "tell", "happened", "happen", "happens", "happening", "decide", "decided",
  "anything", "something", "everything", "ever", "else", "did", "does", "do", "talk", "talked",
  "discuss", "discussed", "mention", "mentioned", "about", "whats", "who", "whom", "whose",
  "many", "much", "often", "typical", "typically", "usually",
]);

/** The words that bound a time still to come: "by today", "until Friday". */
const UNTIL_WORDS = /^(?:by|until|till|up |through)/i;

/** "The last time I went to the dentist", "for the last time": the thing's own time. Not "the last time we spoke", which is a session. */
const LAST_TIME_IT = /\bthe\s+last\s+time\b(?!\s+(?:we|you\s+and\s+i|i)\s+(?:spoke|talked|chatted|met|discussed|went\s+over|worked\s+on|had\s+a\s+(?:conversation|chat|talk))\b)/i;

/**
 * A question about what has happened (second review of #815): under "today"
 * it reads no reminder dates, so "what did I do today" answers as it always
 * did. A closed list of past markers.
 */
const PAST_ASK = new RegExp(
  "\\b(?:" +
    [
      "did", "didn['’]t", "happened", "was", "wasn['’]t", "were", "went", "done", "said", "decided", "finished", "worked",
      "talked", "learned", "learnt", "wrote", "made", "had", "got", "spent", "ate", "met", "saw", "fixed", "changed",
      "discussed", "mentioned", "told", "asked", "sent", "bought",
    ].join("|") +
    ")\\b",
  "i",
);

/** The words only a facts question's own wording carries, never its content. */
function contentTokens(text: string): string[] {
  return [...new Set(tokenize(text))].filter((t) => !STOPWORDS.has(t) && !ASKS_NOTHING.has(t) && !/^\d{1,2}$/.test(t));
}

/** Words that ask for the list of a time still to come, not for a topic (2026-12-26): "what's due next week?", "what's planned today?" */
const LIST_WORDS: ReadonlySet<string> = new Set(["due", "plan", "plans", "planned", "scheduled"]);
/** With those, words that ask what there is to do by a day. */
const DUE_WORDS = new Set([...LIST_WORDS, "need", "must", "overdue", "finish", "complete", "left", "deadline", "deadlines", "task", "tasks", "todo", "todos", "thing", "things", "needs", "doing", "coming", "list", "remind", "reminder", "reminders", "dos", "show", "please", "supposed", "open"]);

/**
 * "WHAT DO I HAVE TO DO BY FRIDAY?" (2026-12-26): the last day that list runs to, for a question with no other topic
 * and not about the past; else null. "Before" is through the day before, and "before my trip on the 14th" too: the
 * trip is `event`. The day is the one still to come (`readLooseDate`); one it doesn't read ("12/18") is `read`'s.
 */
function dueBy(question: string, today: string, read: TimeAsk | null): { cue: string; last: string; event?: string } | null {
  // "By Friday, December 18" is that date; "by end of day tomorrow", tomorrow.
  const asked = question.replace(/\b(?:end of day,?|(?:mon|tues|wednes|thurs|fri|satur|sun)day,?(?=\s+(?:the\s+)?(?!at\b)(?:[a-z]+\s+)?\d))\s+/iu, "");
  const m = /\b(by|until|till|up to|up until|through|before)\s+([^,?!]+?)\s*(?:[,?!]|\.?$)/iu.exec(asked);
  if (m === null) return null;
  const rest = asked.replace(m[0], " ").replace(/\b(?:get|be)\b(.{0,20}?)\bdone\b|\bha(?:ve|s)\b(.{0,8}?)\bgot\b|['’]ve got\b/iu, "$1 $2");
  if (PAST_ASK.test(rest) || !contentTokens(rest).every((t) => DUE_WORDS.has(t))) return null;
  const cue = m[0].replace(/\W+$/u, "");
  const before = /^before$/iu.test(m[1] as string);
  const bound = read?.said?.from === OPEN_START ? read.said.to : null;
  // "Until October", in December, is the one gone. "Before May" is read as last May too, but nothing is due before that.
  if (!before && bound !== null && bound < today) return null;
  const on = before ? /^(.+)\s+on\s+(.+)$/iu.exec(m[2] as string) : null;
  const said = on?.[2] ?? (m[2] as string);
  const named = said.replace(/^(?:the\s+)?end of (?=next\b|today\b|(?:the|this) year)/iu, "").replace(/^the year$/iu, "this year");
  const day = parseCalendarDate(readLooseDate(named, today, "ahead")?.text);
  // Only the whole phrase: "before this week's newsletter" is about the newsletter.
  const last = day === null ? (read?.cue === cue ? bound : null) : before && !/\bend of\b/iu.test(said) ? addDays(day.first, -1) : day.last;
  if (last === null || last < today) return null;
  return { cue, last, ...(on === null ? {} : { event: on[1] as string }) };
}

/**
 * What facts mode reads off the counterpart — a `Counterpart` is one; a tool
 * holding only a store and a recall (`tools/recall-bench`) can pass those, and
 * the subject way and "the last session" then answer nothing.
 */
export interface FactsSource {
  readonly store: ReadOnlyStore;
  readonly recall: { readonly tunables: Counterpart["recall"]["tunables"] };
  readonly schemas?: Pick<Counterpart["schemas"], "subjectsIn" | "aliasIndex">;
  readonly comingUp?: Counterpart["comingUp"];
  readonly spans?: Counterpart["spans"];
  readonly chaptersHereFor?: Counterpart["chaptersHereFor"];
}

export interface FactsContext {
  readonly counterpart: FactsSource;
  readonly sessionId: string;
  /** The asking session's directory, for "the last session"; none at the console. */
  readonly scope?: string;
  /** The question embedded in line; null when it could not be. */
  readonly vector: readonly number[] | null;
  readonly semantic: SemanticSource;
  /** Not read by facts mode; here so one context object serves both modes. */
  readonly asker?: FeelingWhose;
  /** What a night's reader may not be shown (`core/dream/slices.ts`): read as removed. */
  readonly closed?: ReadonlySet<string>;
  /** May a folded memory's words be shown under its summary here: not closed by the folder setting, nor another project's work. None at the console: all. */
  readonly mayShow?: (id: string) => boolean;
}

export type FactWay = "words" | "meaning" | "subject" | "time" | "session";

export interface EarlierVersion {
  /** Its title, or the start of its words. */
  readonly text: string;
  readonly learned: string | null;
  /** When it happened (or was planned for), when the memory it is under has another date or none (2026-12-26). */
  readonly happened?: { readonly on: string; readonly word: string };
  /** When it stopped being current, `YYYY-MM-DD` in the store's zone. */
  readonly changed: string | null;
  /** A separate memory (a `changed` pair) has an id to open; an in-place version has none. */
  readonly id?: string;
  /**
   * A part a dream fold gathered (its pair's source is `fold`): shown as
   * `part: …, folded in <date>`, never `earlier … changed` — the fold did not
   * replace it (2026-11-14, `recall/standing.ts#foldedOver`).
   */
  readonly folded?: true;
}

/**
 * A version settled as `corrected` — it was wrong. Archived, so never a result
 * of its own; named under the memory that corrected it so it can be opened by
 * id (a wrong correction must not make a true memory unreachable).
 */
export interface CorrectedVersion {
  /** Its title, or the start of its words. */
  readonly text: string;
  readonly learned: string | null;
  /** When it was corrected, `YYYY-MM-DD` in the store's zone. */
  readonly corrected: string | null;
  readonly id: string;
}

/** A result's words cut for a smaller room, each with its own place kept (`deliberate.ts#focusExcerpt`). */
export interface ItemCut {
  readonly body: string;
  readonly focus?: ExcerptFocus;
  readonly match?: { readonly start: number; readonly end: number };
  readonly mid?: true;
  /** A request to keep it to oneself, from the words left out: shown after the note of them (`deliberate.ts#focusWithRequest`). */
  readonly asked?: string;
}

function cutOf(e: FocusedExcerpt & { readonly asked?: string }): ItemCut {
  return { body: unbroken(e.text), ...(e.focus === undefined ? {} : { focus: e.focus }), ...(e.match === undefined ? {} : { match: e.match }), ...(e.mid === true ? { mid: true as const } : {}), ...(e.asked === undefined ? {} : { asked: unbroken(e.asked) }) };
}

export interface FactItem {
  readonly id: string;
  /** Below reach (`deliberate.ts#hasFaded`): ranked with the rest, body shown, labeled faded. */
  readonly faded: boolean;
  readonly title: string | null;
  /** The title, or the start of the words when there is none. */
  readonly line: string;
  readonly kind: string;
  readonly journal: boolean;
  /** For a journal entry: which chapter the excerpt is from, of how many. */
  readonly chapter?: { readonly n: number; readonly of: number };
  /** The words: whole when short, else an excerpt. */
  readonly body: string;
  /**
   * Where the question's words matched in `body`, when the excerpt was moved
   * off the head to them (QX1, `deliberate.ts#focusExcerpt`): a smaller
   * excerpt, short of room, stays on it.
   */
  readonly focus?: ExcerptFocus;
  /**
   * The excerpt at `RECALL_EXCERPT_CHARS` (300), with its own focus, for an
   * answer short of room (LC1): set when `body` runs past 300, so the step
   * back from `FACTS_WHOLE_CHARS` shows what a 300 excerpt shows, focused on
   * the question's part as QX1 focuses it, not a cut of the longer one.
   */
  readonly short?: ItemCut;
  /** The same at each of `FACTS_MIDDLE_CHARS` (600, 500) that `body` runs past, by its step. */
  readonly middle?: Readonly<Record<number, ItemCut>>;
  /** Where the question's heaviest word is in `body`, when `body` is the head of longer words: a smaller cut keeps it. */
  readonly match?: { readonly start: number; readonly end: number };
  /** `body` opens, breaks off or closes inside a sentence (`core/excerpt.ts`); said when it is shown (`leftOut`). */
  readonly mid?: true;
  /** The request `body` leaves out (`ItemCut.asked`). */
  readonly asked?: string;
  /** All the words, when `body` leaves out few enough that they may be shown instead (`FACTS_FILL_CHARS`). */
  readonly full?: string;
  /** How long the words `body` is an excerpt of are (a chapter's own, not its journal's), so what is left out can be counted. */
  readonly wordChars: number;
  /**
   * A match the open end's before-block added past TW1's picks (HR2, A2):
   * shown at `RECALL_EXCERPT_CHARS`, and left out before any result steps
   * back from `FACTS_WHOLE_CHARS` for room (`renderFactsShown`).
   */
  readonly edge?: true;
  readonly bodyChars: number;
  readonly whole: boolean;
  /** The words hold a list or a table (`blockOf`): said on a cut excerpt, so a reader knows to read it whole. */
  readonly block?: string;
  readonly saidBy: string | null;
  /**
   * A reader host's own note (CX2, `core/reader-note.ts`): whose it is and that
   * its `me` or `us` is not the counterpart's — "gpt-x in Codex's own note about
   * itself and the owner — not about us". Absent on an ordinary memory.
   */
  readonly reader?: string;
  readonly status: string | null;
  readonly occurredOn: string | null;
  /**
   * Its reminder date (`event_date`; a day, a month, a range or a year), as the
   * line says `due <date>` (2026-11-13). For a repeat, an occurrence: the one a
   * window still to come matched it by, else the next on or after today.
   * Absent when it has none.
   */
  readonly due?: string;
  /** How a repeating reminder comes round ("every Tuesday"); absent for a one-off. */
  readonly every?: string;
  /** That day has gone by and it is still owed: in a list of what is due by a day, or a repeat whose last occurrence is still open. */
  readonly overdue?: true;
  /** A repeat's last occurrence is `due` and still owed: how many days late, as the wake's "Coming up" counts them. */
  readonly overdueDays?: number;
  /** With `overdueDays`: the occurrence after it. */
  readonly next?: string;
  /** When it was learned, `YYYY-MM-DD` in the store's zone (a chapter: when first written). */
  readonly learned: string | null;
  /** A chapter's latest write, when later than `learned`. */
  readonly lastWritten?: string | null;
  /**
   * For a current open or state memory (P8 §4, `core/updated.ts`): the day of
   * its last authored write, `YYYY-MM-DD`, said `updated <date>`. Not a
   * confirmation. Absent on anything else.
   */
  readonly updated?: string;
  /** The day the same words, forgotten, were said again and brought it back (`core/bring-back.ts`). Absent on most. */
  readonly saidAgain?: string;
  /**
   * The time of day it was learned, `HH:MM` in the store's zone (its
   * `created_at`). Absent for a journal entry and for an old row with no
   * `created_at`. Shown only beside another result of the same day
   * (`sameDayTimes`).
   */
  readonly learnedAt?: string;
  readonly where: string | null;
  readonly who: string | null;
  /** True unless it is an earlier version shown on its own (its current one not shown). */
  readonly current: boolean;
  /** For an earlier version shown on its own: the current one's id ("a later version" when this asker may not be told it). */
  readonly now?: string;
  /** With `now`: nothing live holds now, and `now` is the forgotten replacement (`recall/standing.ts#labelHead`). */
  readonly nowFaded?: true;
  /** The replacement was erased: `now` names nothing to open. */
  readonly nowErased?: true;
  /** With `now`: a dream fold's part — `folded into <now>`, not `earlier — now` (`recall/standing.ts#foldedOver`). */
  readonly folded?: true;
  /** On a summary: the folded memory that matched best, shown under it (`facts-part.ts`). Counted nowhere. */
  readonly part?: FoldPart;
  readonly earlier: readonly EarlierVersion[];
  readonly earlierMore: number;
  /** Of the hidden ones, how many are a fold's parts (`folded`): said `+N more parts`, apart (2026-11-14). */
  readonly partsMore?: number;
  /** Corrected (wrong) versions of it: every one, named or not. */
  readonly corrected: number;
  /**
   * The corrected versions named, at most `FACTS_CORRECTED_SHOWN`: those the
   * question's words reach first, then the latest corrected. Absent when none
   * is named (none corrected, or none this asker may be told of).
   */
  readonly correctedShown?: readonly CorrectedVersion[];
  /** Pair labels besides earlier/corrected: disagrees with, unsettled. */
  readonly standing: readonly string[];
  /** What this rule or fact holds until, as written (FL3, 2026-12-16, `meta.holdsUntil`); absent when it names none. */
  readonly holdsUntil?: string;
  /** A holds-until in date words, the date it named when written ("next Friday" → `2026-09-04`); absent otherwise. */
  readonly holdsUntilOn?: string;
  /** The day the night thought what it holds until may have happened (FL3, `close-hint.ts#holdsMayHaveEnded`); absent when it did not. */
  readonly holdsEnded?: string;
  readonly ways: readonly FactWay[];
  /**
   * Under a time window: whether its event date, its reminder date (a window
   * reaching past today, `dueIn`) or (neither) its learned date put it there.
   */
  readonly timeBy?: TimeBy;
  readonly score: number;
}

/** What put a result inside the time window asked (`inWindow`). */
export type TimeBy = "event" | "due" | "learned" | "said-again";

export interface FactsTime {
  readonly cue: string;
  readonly said: DayWindow | null;
  readonly window: DayWindow | null;
  readonly stretch: number;
  /** An event or the last session, resolved — or `date: null` when it could not be. */
  readonly anchor?: {
    readonly kind: "event" | "session";
    readonly phrase: string;
    readonly date: string | null;
    readonly id?: string;
    readonly session?: string;
  };
  /** Matches that fell outside the window (the same ways, not weak). */
  readonly outside: number;
  /** A list of what is due by a day (`dueBy`). */
  readonly dueBy?: true;
  /** With it, "before my trip on the 14th": what was named, in the question's words. */
  readonly beforeEvent?: string;
  /** With it, on page 1: reminders due before the week `overdue` reaches back, still owed. The newest `FACTS_OLDER_IDS`, by id. */
  readonly olderOpen?: { readonly of: number; readonly ids: readonly string[] };
  /**
   * A soft word ("lately"): `said` is the past week, `window` is null —
   * nothing was filtered; matches inside `said` were ranked first. Absent for
   * a window that filters (a soft word in a question that is only time).
   */
  readonly soft?: true;
  /**
   * The window left almost nothing (`FACTS_THIN_INSIDE`): `inside` matched in
   * it and `outside` outside, so nothing was filtered by date; `window` is
   * null and `said` the window as read, whose matches lead.
   */
  readonly thin?: {
    readonly inside: number;
    readonly outside: number;
    /** The matches inside the window: they lead, and a line marks where the rest begin. */
    readonly ids: readonly string[];
    /** A clock the window had (a bare "after 9 PM" read as today), as `YYYY-MM-DD HH:MM` bounds. */
    readonly clock?: { readonly from: string; readonly to: string };
  };
}

/**
 * One line of the title tail (`FACTS_TAIL_SIZE`): the next matches after the
 * page's bodies, by rank. Shown, never credited.
 */
export interface FactTailItem {
  readonly id: string;
  /** The title (or the start of the words), cut at `FACTS_TAIL_TITLE_CHARS`. */
  readonly line: string;
  /** Its event date, else when it was learned (a chapter: when first written); null when none is known. */
  readonly date: string | null;
  /** The window took it by its reminder date, which `date` then is (shown `due <date>`). */
  readonly due?: true;
  readonly overdue?: true;
  readonly journal: boolean;
  readonly faded: boolean;
  /**
   * Settled over and shown on its own (its current version is one this asker
   * may not see, so it did not fold): the end of its chain, as a body's
   * `now` names it, or "a later version". The one mark a settled-over memory
   * carries wherever its title is shown (`recall/standing.ts#earlierMark`;
   * review of #544).
   */
  readonly now?: string;
  /** With `now`: it is the forgotten replacement, marked so (`labelHead`). */
  readonly nowFaded?: true;
  /** The replacement was erased: `now` names nothing to open. */
  readonly nowErased?: true;
  /** With `now`: a dream fold's part, marked `folded into …` (`earlierMark`). */
  readonly folded?: true;
}

export interface FactsResult {
  readonly mode: "facts";
  readonly reason: "answered" | "nothing-came";
  readonly semantic: SemanticSource;
  /** Distinct facts that matched (main list, folded versions not counted apart). */
  readonly matched: number;
  readonly page: number;
  readonly pages: number;
  /** The page's results, in order. */
  readonly memories: readonly FactItem[];
  /**
   * The window's best matches from before it (TW1; `FACTS_FROM_BEFORE_SIZE` at
   * most), shown after the results under their own label: outside the time
   * asked, never in `matched`, never displacing a result. Shown with their
   * words, so they are in the answer's `ids`, seen and quotable. `of`: the
   * matches wholly before the window above the outside count's weak bar, these
   * among them. Page 1 only; absent when there are none.
   */
  readonly fromBefore?: {
    readonly items: readonly FactItem[];
    readonly of: number;
    /**
     * Set when the window ends before the store's first dated day and holds
     * nothing (HR2, OM10's P-E): that day, and `items` are the best matches
     * from after the window, not before it.
     */
    readonly early?: string;
    /**
     * Set when a stated window holds no match and none lies before it, but
     * some lie after it (OM27-A, P4(ii)): `items` are the best of those, and
     * `of` counts them.
     */
    readonly after?: true;
    /**
     * Set when the time asked is a stated one still to come (OM27-A; with or
     * without a match in it since 2026-12-26): `items` are the best told before
     * it, `FACTS_FROM_BEFORE_OPEN_SIZE` at most, none due in or after it.
     */
    readonly ahead?: true;
    /** With `ahead`, for a question that only asks for the plans of that time: `items` are plans with no date, the newest. */
    readonly undated?: true;
  };
  /**
   * The title tail: up to `FACTS_TAIL_SIZE` matches after this page's, in
   * rank order (they are the next page's results). Not results: never in the
   * answer's `ids`, never credited for being listed.
   */
  readonly tail: readonly FactTailItem[];
  /**
   * The reminders due in a window still to come that the question's words and
   * meaning did not reach (`FACTS_ALSO_DUE_SIZE` at most, by date; `more` the
   * rest). Not results: not in `matched`, not in the answer's `ids`, never
   * credited. Absent when there are none, or the question is only time.
   */
  readonly alsoDue?: {
    readonly items: readonly { readonly id: string; readonly line: string; readonly due: string; readonly every?: string }[];
    readonly more: number;
  };
  /** How many of the `matched` facts are faded (below reach): ranked with the rest, each labeled. */
  readonly faded: number;
  readonly weak: number;
  readonly duplicates: number;
  readonly meaningCapped: boolean;
  readonly time: FactsTime | null;
  readonly subjects: readonly { readonly id: string; readonly name: string }[];
  /** Every candidate any way reached, before the window, folding and the weak tail. */
  readonly considered: number;
  /** Live rows in the store. */
  readonly storeSize: number;
  /** What kept a matched row out, counted — for the durable row only, never the wire. */
  readonly blockedBy: Readonly<Record<string, number>>;
  /** Today in the store's zone — what the answer's short dates are relative to. */
  readonly today: string;
}

interface Candidate {
  readonly id: string;
  score: number;
  readonly ways: Set<FactWay>;
  timeBy?: TimeBy;
  /**
   * Earlier memories (changed pairs) folded into this one because they matched,
   * each with the score it matched at — what orders its `earlier:` lines.
   */
  readonly foldedEarlier: Map<string, number>;
  /**
   * Added to the score for the ORDER only (HR2): inside "as of D", nearness to
   * D (`FACTS_EDGE_LEAD`). Never moves a bar, a count or what is kept.
   */
  lead?: number;
}

/** The row's learned moment and dates in the store's zone. */
function learnedOf(row: RecallRow, zone: string): string | null {
  if (row.created_at !== null && row.created_at > 0) return localDate(row.created_at, zone);
  return row.learned_on.length > 0 ? row.learned_on : null;
}

function metaOf(row: RecallRow): Record<string, unknown> {
  if (row.meta === null || row.meta.length === 0) return {};
  try {
    const m = JSON.parse(row.meta) as unknown;
    return m !== null && typeof m === "object" ? (m as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Never a result: the self page (delivered whole at the wake), a handoff (a directory's pointer), and a card
 *  (2026-10-11): the index that reaches its memories by name, a stub that asserts nothing itself. And, for
 *  now, a belief (wave 2 lane C, 2026-10-21): invisible until lane E shows beliefs in a slot of their own. */
function neverAResult(row: RecallRow): boolean {
  if (row.type !== "schema") return false;
  const role = metaOf(row)["role"];
  return role === "page" || role === "handoff" || role === "entity" || role === "belief";
}

function sessionOf(row: RecallRow): string | null {
  if (row.origin_session !== null && row.origin_session.length > 0) return row.origin_session;
  if (row.type === "episode") {
    const s = metaOf(row)["sessionId"];
    return typeof s === "string" ? s : null;
  }
  return null;
}

/**
 * The reminder date a line says (`dueLine`). `overdueDays` and `next`: a
 * repeat whose last occurrence went by and is still owed, said as the wake
 * says it ("1 day overdue"), with the occurrence after it.
 */
interface DueSaid {
  readonly date: string;
  readonly every?: string;
  readonly overdue?: true;
  readonly overdueDays?: number;
  readonly next?: string;
}

/**
 * A due date this far from today or further is written with its year, though
 * the year is this one (2026-12-31): on Jan 2, "due Fri 12-31, every December
 * 31" read as the day just gone, not the one twelve months on. Half a year:
 * nearer than that, a month and day can only be the coming one.
 */
export const FACTS_DUE_WHOLE_DAYS = 183;

/** A due date for a line (`shortDateWithWeekday`), whole when it is far off (`FACTS_DUE_WHOLE_DAYS`). */
export function dueDateWords(ymd: string | null, today: string, weekday = true): string {
  const c = ymd === null ? null : parseCalendarDate(ymd);
  const far = c !== null && c.precision === "day" && Math.abs(daysBetween(today, c.first)) >= FACTS_DUE_WHOLE_DAYS;
  const at = far ? "0000-01-01" : today;
  return weekday ? shortDateWithWeekday(ymd, at) : shortDate(ymd, at);
}

/** A repeating reminder, by id (`Store.recurringMemories`): its anchor day and its rule. */
type Repeats = ReadonlyMap<string, { readonly anchor: string; readonly rule: Recurrence }>;

/**
 * THE REMINDER DATE A WINDOW STILL TO COME TAKES (2026-11-13, the wren
 * findings' P5, lightly held): the row's `event_date` when it falls in `ahead`
 * (the part of the window from today on), else null. A repeat is read by its
 * occurrences there (`occurrenceBetween`, as the wake's "Coming up" finds
 * them), an occurrence already closed as done (`closeOccurrence`: its firing
 * row `suppressed`) skipped for the next. A one-off marked done whose date
 * ends by today is when it happened, not a reminder (`prospective/derive.ts`
 * "done"), nor one due today that a newer done memory says happened (the
 * wake's `happenedAlready`, which settles nothing dated after today); one
 * marked done with a date still ahead is left in, as the wake leaves it.
 * Reads only.
 */
function dueIn(
  row: RecallRow,
  ahead: DayWindow,
  today: string,
  repeats: Repeats,
  closed: (id: string, occurrence: string, anchor: string, rule: Recurrence) => boolean,
  happened: (id: string) => boolean,
): string | null {
  const date = row.event_date;
  if (date === null || date.length === 0) return null;
  const repeat = repeats.get(row.id);
  if (repeat !== undefined) {
    let from = ahead.from;
    // A few closed in a row is already more than the wake ever closes; stop there.
    for (let i = 0; i < 3; i += 1) {
      const occurrence = occurrenceBetween(repeat.anchor, repeat.rule, from, ahead.to);
      if (occurrence === null) return null;
      if (!closed(row.id, occurrence, repeat.anchor, repeat.rule)) return occurrence;
      from = addDays(occurrence, 1);
    }
    return null;
  }
  const c = parseCalendarDate(date);
  if (c === null || c.first > ahead.to || c.last < ahead.from) return null;
  if (statusOf(row.status) === "done" && c.last <= today) return null;
  if (c.precision === "day" && c.first === today && happened(row.id)) return null;
  return date;
}

/**
 * Is the row inside the window — by its event date when it has one, else by
 * when it was learned (a chapter: anywhere between its first and latest
 * write)? A clock window also asks the learned moment's time of day. With
 * `due` (a window reaching past today), a reminder date inside the window's
 * days still to come puts it there too, ahead of the learned date
 * (`dueIn`); without it, exactly as before. A memory with no day of its own
 * is in a window by the moment it was said again, too (`again`).
 */
function inWindow(
  row: RecallRow,
  window: DayWindow,
  clock: TimeAsk["clock"],
  zone: string,
  chapterDates?: (id: string) => readonly string[],
  due?: (row: RecallRow) => string | null,
  again?: (id: string) => number | undefined,
): TimeBy | null {
  // A chapter is also inside the window when one of its headings is dated
  // there: an episode written up the next morning names the day it was about.
  if (row.type === "episode" && chapterDates !== undefined && clock === null) {
    if (chapterDates(row.id).some((d) => d >= window.from && d <= window.to)) return "learned";
  }
  if (row.occurred_on !== null) {
    const c = parseCalendarDate(row.occurred_on);
    if (c !== null) {
      if (c.first <= window.to && c.last >= window.from) return "event";
      // Done on one day, due on another ("booked the vet" on the 5th, the visit on the 15th).
      return due !== undefined && due(row) !== null ? "due" : null;
    }
  }
  if (due !== undefined && due(row) !== null) return "due";
  const first = row.created_at;
  if (first === null || first <= 0) {
    const d = row.learned_on;
    return d.length > 0 && d >= window.from && d <= window.to ? "learned" : null;
  }
  const last = row.type === "episode" && row.updated_at !== null ? Math.max(first, row.updated_at) : first;
  const within = (from: number, to: number): boolean =>
    clock !== null ? localKey(to, zone) >= clock.from && localKey(from, zone) <= clock.to : localDate(to, zone) >= window.from && localDate(from, zone) <= window.to;
  if (within(first, last)) return "learned";
  const back = again?.(row.id);
  return back !== undefined && within(back, back) ? "said-again" : null;
}

/**
 * Is the row wholly BEFORE the window (TW1)? By its event date when it has
 * one (its last day before the window's first), else by when it was learned
 * (a chapter: its latest write, and every dated heading, before it). A row
 * after the window, or straddling it, is not; nor one with a reminder date
 * on or after the window's first day, or a repeat (it comes round again;
 * review of #904).
 */
function beforeWindow(row: RecallRow, window: DayWindow, zone: string, chapterDates: (id: string) => readonly string[], repeats: () => ReadonlyMap<string, unknown>): boolean {
  if (window.from === OPEN_START) return false;
  if (row.event_date !== null && row.event_date.length > 0) {
    if (repeats().has(row.id)) return false;
    const due = parseCalendarDate(row.event_date);
    if (due === null || due.last >= window.from) return false;
  }
  if (row.type === "episode" && chapterDates(row.id).some((d) => d >= window.from)) return false;
  if (row.occurred_on !== null) {
    const c = parseCalendarDate(row.occurred_on);
    if (c !== null) return c.last < window.from;
  }
  const first = row.created_at;
  if (first === null || first <= 0) return row.learned_on.length > 0 && row.learned_on < window.from;
  const last = row.type === "episode" && row.updated_at !== null ? Math.max(first, row.updated_at) : first;
  return localDate(last, zone) < window.from;
}

/**
 * Is the row dated wholly AFTER the window's last day (review of #904)? By
 * its event date when it has one, else by when it was learned. A window with
 * an open end has no after.
 */
function afterWindow(row: RecallRow, window: DayWindow, zone: string): boolean {
  if (window.to === OPEN_END) return false;
  if (row.occurred_on !== null) {
    const c = parseCalendarDate(row.occurred_on);
    if (c !== null) return c.first > window.to;
  }
  const first = row.created_at;
  if (first === null || first <= 0) return row.learned_on.length > 0 && row.learned_on > window.to;
  return localDate(first, zone) > window.to;
}

/** A date for a header or a line: `MM-DD` this year, else the whole date. */
export function shortDate(ymd: string | null, today: string): string {
  if (ymd === null || ymd.length === 0) return "";
  const c = parseCalendarDate(ymd);
  if (c === null) return ymd;
  const year = today.slice(0, 4);
  const one = (d: string): string => (d.slice(0, 4) === year ? d.slice(5) : d);
  if (c.precision === "day") return one(c.first);
  if (c.precision === "range") return `${one(c.first)}..${one(c.last)}`;
  return c.text;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/**
 * A fact's event date with its weekday in front ("Mon 05-15", "Mon 05-15..Wed 05-17"),
 * so "on Monday" can be matched without the reader working weekdays out
 * (2026-10-16). The weekday is the calendar date's own, not any zone's. Only the
 * facts line's event date uses it; every other date keeps `shortDate`.
 */
export function shortDateWithWeekday(ymd: string | null, today: string): string {
  if (ymd === null || ymd.length === 0) return "";
  const c = parseCalendarDate(ymd);
  if (c === null) return ymd;
  const year = today.slice(0, 4);
  const one = (d: string): string => {
    // 1970-01-04 was a Sunday.
    const weekday = WEEKDAYS[((daysBetween("1970-01-04", d) % 7) + 7) % 7] as string;
    return `${weekday} ${d.slice(0, 4) === year ? d.slice(5) : d}`;
  };
  if (c.precision === "day") return one(c.first);
  if (c.precision === "range") return `${one(c.first)}..${one(c.last)}`;
  return c.text;
}

function plainLine(text: string, max: number): string {
  const flat = text
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
}

/**
 * A TRUE NEAR-COPY, the one "same as" pair that folds (S2): the same words in
 * the same order (case, punctuation and spacing aside; every word counts, two
 * letters, "almost" and "his" included), the same title, and the same speaker,
 * status, event date and reminder date, the same kind and folder, both open or
 * neither. Anything else is shown beside its partner.
 */
export function sameWordsExactly(
  a: { title: string | null; body: string },
  b: { title: string | null; body: string },
  ra: (Pick<RecallRow, "said_by" | "status" | "occurred_on" | "event_date" | "kind" | "origin_scope"> & { readonly open: boolean }) | undefined,
  rb: (Pick<RecallRow, "said_by" | "status" | "occurred_on" | "event_date" | "kind" | "origin_scope"> & { readonly open: boolean }) | undefined,
): boolean {
  const seq = (t: string | null): string => (t ?? "").toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? "";
  if (ra === undefined || rb === undefined) return false;
  if (ra.said_by !== rb.said_by || ra.status !== rb.status || ra.occurred_on !== rb.occurred_on || ra.event_date !== rb.event_date) return false;
  // Nor another kind, another folder, or one still open beside one that is not.
  if (ra.kind !== rb.kind || ra.origin_scope !== rb.origin_scope || ra.open !== rb.open) return false;
  return seq(a.body).length > 0 && seq(a.body) === seq(b.body) && seq(a.title) === seq(b.title);
}

/**
 * A linked pair on one page sits together: each result's "same as" partners
 * right after it (S2). Within the page only, so every page holds the same ids
 * whatever depth the walk went to, and no id is shown on two pages.
 */
function sameTogether<T extends { readonly id: string }>(page: readonly T[], sameOf: ReadonlyMap<string, readonly SameLink[]>): T[] {
  if (sameOf.size === 0) return [...page];
  const byId = new Map(page.map((c) => [c.id, c] as const));
  const placed = new Set<string>();
  const ordered: T[] = [];
  for (const c of page) {
    if (placed.has(c.id)) continue;
    placed.add(c.id);
    ordered.push(c);
    for (const l of sameOf.get(c.id) ?? []) {
      const p = byId.get(l.other);
      if (p === undefined || placed.has(p.id)) continue;
      placed.add(p.id);
      ordered.push(p);
    }
  }
  return ordered;
}

/** A result's "same as" lines (S2), each naming the other memory only when this asker may see it. */
function withSameLinks(
  item: FactItem,
  links: readonly SameLink[],
  folded: readonly string[],
  shown: ReadonlySet<string>,
  rowOf: (id: string) => RecallRow | undefined,
): FactItem {
  if (links.length === 0) return item;
  const lines: string[] = [];
  for (const id of folded) {
    const r = rowOf(id);
    if (r === undefined) continue;
    const seat = r.origin_session === null ? "another session" : `session ${r.origin_session.slice(0, 8)}`;
    lines.push(`also heard via ${seat}, same words · ${id}`);
  }
  for (const l of links) {
    if (folded.includes(l.other) || rowOf(l.other) === undefined) continue;
    lines.push(shown.has(l.other) ? `same as ${l.other} (both shown)` : `same as ${l.other} (open by id)`);
  }
  return lines.length === 0 ? item : { ...item, standing: [...item.standing, ...lines] };
}

function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter += 1;
  return inter / (a.size + b.size - inter);
}

/** What two results are compared on for near-duplicates: their words, and their lines when one holds a list or a table. */
interface Likeness {
  readonly words: ReadonlySet<string>;
  readonly lines: ReadonlySet<string>;
  readonly block: boolean;
}

function likeness(doc: { title: string | null; body: string }): Likeness {
  const lines = new Set(doc.body.split("\n").map((l) => tokenize(l).join(" ")).filter((l) => l.length > 0));
  return { words: new Set(tokenize(`${doc.title ?? ""}\n${doc.body}`)), lines, block: blockOf(doc.body) !== null };
}

/**
 * Token overlap, or LINE overlap when either holds a list or a table (review
 * of #409): a long list's token set is mostly its shape, so three different
 * 100-item inventories read 0.99 alike by words and two were hidden behind
 * the first. By lines, a list pasted twice (or retitled) still folds.
 */
function alike(a: Likeness, b: Likeness): number {
  return a.block || b.block ? jaccard(a.lines, b.lines) : jaccard(a.words, b.words);
}

/**
 * THE FACTS ANSWER to one question. Reads only; never throws on a row that
 * will not read (that row is skipped).
 */
export function factsRecall(ctx: FactsContext, question: string, opts: { page?: number } = {}): FactsResult {
  const store = ctx.counterpart.store.asShown();
  const zone = store.zone();
  const now = store.now();
  const today = localDate(now, zone);
  const day = store.livedDay();
  const page = opts.page !== undefined && Number.isInteger(opts.page) && opts.page >= 1 ? opts.page : 1;

  // ── the rows, once ──────────────────────────────────────────────────────
  // A person card's facts are on their card, never in an answer (PEOPLE-2); their originals are here.
  const cardFacts = safe(() => store.cardFactIds(), new Set<string>());
  const denied = new Set([...safe(() => store.deniedIds(), [] as string[]), ...(ctx.closed ?? []), ...cardFacts]);
  const rows = new Map<string, RecallRow>();
  for (const r of safe(() => store.recallRows(), [] as RecallRow[])) {
    if (denied.has(r.id)) continue;
    rows.set(r.id, r);
  }
  const storeSize = rows.size;
  const blockedBy: Record<string, number> = {};
  const blocked = (why: string): void => {
    blockedBy[why] = (blockedBy[why] ?? 0) + 1;
  };
  /** A row that may be a result for this asker. */
  const visible = (id: string): RecallRow | undefined => {
    const r = rows.get(id);
    if (r === undefined || neverAResult(r)) return undefined;
    return r;
  };

  // ── time ────────────────────────────────────────────────────────────────
  const readTime = safe(() => readTimeAsk(question, { now, zone }), null);
  // "THE LAST TIME I went to the dentist" is the visit's, not our last talk's: no time to filter or lead by.
  const theVisits = readTime?.cue === "last time" && LAST_TIME_IT.test(question) && contentTokens(readTime.rest).length > 0;
  // "Tonight", asked forward, is today's plan: a plan is dated by its day, and what was learned today by no hour of tonight.
  const stillToCome = readTime !== null && readTime.clock !== null && readTime.bareClock !== true && readTime.clock.to > localKey(now, zone) && !PAST_ASK.test(question);
  let time = theVisits ? null : readTime !== null && stillToCome ? { ...readTime, clock: null } : readTime;
  const list = dueBy(question, today, time);
  if (list !== null) time = { cue: list.cue, said: { from: today, to: list.last }, window: { from: today, to: list.last }, stretch: 0, clock: null, anchor: null, rest: "" };
  let rest = time?.rest ?? question;
  let window: DayWindow | null = time?.window ?? null;
  let anchor: FactsTime["anchor"];
  let anchorSession: string | null = null;
  let anchorStretch: Stretch | null = null;

  const words = (text: string): { scores: Map<string, number>; idfTotal: number; tokens: string[]; weights: Map<string, number> } => {
    const tokens = contentTokens(text);
    // One word per index term: "bake … baking" is asked once, over both forms
    // (the store stems them, and asks for the forms as written too, so a row
    // from before the v7 re-stem still matches).
    const groups = new Map<string, string[]>();
    for (const tok of tokens) {
      const key = stemTerm(tok);
      groups.set(key, [...(groups.get(key) ?? []), tok]);
    }
    const asked = [...groups.values()].map((forms) => forms.join(" "));
    const df = safe(() => store.docFrequency(asked), new Map<string, number>());
    const scores = new Map<string, number>();
    // Each stemmed term's weight, as it ranked: the excerpt's focus reads it (QX1).
    const weights = new Map<string, number>();
    let idfTotal = 0;
    const tunables = ctx.counterpart.recall.tunables;
    for (const forms of groups.values()) {
      const tok = forms.join(" ");
      const n = df.get(tok) ?? 0;
      // Everyday words weigh less (2026-10-19, an experiment): the most
      // content-like form speaks for the group.
      const plain = Math.max(...forms.map((f) => everydayFactor(safe(() => store.wordNorm?.(f) ?? null, null), tunables)));
      const idf = informativeness(n, storeSize) * plain;
      if (n <= 0 || idf <= 0) continue;
      idfTotal += idf;
      weights.set(stemTerm(forms[0] as string), idf);
      const hits = safe(() => store.search(tok, n, undefined, { without: cardFacts }), []);
      const top = hits[0]?.score ?? 0;
      for (const h of hits) {
        const shade = top > 0 ? 0.5 + 0.5 * (h.score / top) : 1;
        scores.set(h.id, (scores.get(h.id) ?? 0) + idf * shade);
      }
    }
    if (idfTotal > 0) for (const [id, s] of scores) scores.set(id, s / idfTotal);
    return { scores, idfTotal, tokens, weights };
  };

  if (time?.anchor?.kind === "event") {
    const phrase = time.anchor.phrase;
    const found = words(phrase).scores;
    let best: { id: string; score: number } | null = null;
    for (const [id, score] of found) {
      if (visible(id) === undefined) continue;
      if (best === null || score > best.score || (score === best.score && id < best.id)) best = { id, score };
    }
    const row = best === null ? undefined : rows.get(best.id);
    // An event dated to a month or a range of days is all of it, as the
    // window reads a row's date (`inWindow`), not its first day (OM27-A,
    // P4(iii)): "around the move", the move dated 2024-05, is May give or
    // take the stretch, not 04-29..05-03. A day stays a day; a year-only date
    // is still read as its first day (a whole year is no anchor).
    const stated = row === undefined ? null : parseCalendarDate(row.occurred_on ?? "");
    // A range past a month long is read as its first day, as a year is: a season is no anchor (review of #1004).
    const whole = stated !== null && (stated.precision === "month" || (stated.precision === "range" && daysBetween(stated.first, stated.last) <= 31));
    const date = row === undefined ? null : whole && stated !== null ? stated.text : (stated?.first ?? learnedOf(row, zone));
    if (date !== null && best !== null) {
      const from = whole && stated !== null ? stated.first : date;
      const to = whole && stated !== null ? stated.last : date;
      window = { from: addDays(from, -FACTS_ANCHOR_DAYS), to: addDays(to, FACTS_ANCHOR_DAYS) };
      anchor = { kind: "event", phrase, date, id: best.id };
    } else {
      // Nothing names it: the phrase stays part of the question, and nothing is filtered by time.
      anchor = { kind: "event", phrase, date: null };
      rest = question;
    }
  } else if (time?.anchor?.kind === "session") {
    const found = lastSession(ctx, rows, zone);
    if (found !== null) {
      // "What did we decide last time about the fence?" names its topic: that session's rows lead, and nothing is
      // filtered, or a decision of the session before is hidden. "Last time" alone, or "last session", is the window.
      if (time.cue !== "last time" || contentTokens(time.rest).length === 0) window = { from: found.from, to: found.to };
      anchorSession = found.session;
      anchorStretch = found.stretch;
      anchor = { kind: "session", phrase: time.cue, date: found.from === found.to ? found.from : `${found.from}..${found.to}`, session: found.session };
    } else {
      anchor = { kind: "session", phrase: time.cue, date: null };
    }
  }

  // ── the four ways ───────────────────────────────────────────────────────
  const w = words(rest);
  const subjectIds = safe(() => ctx.counterpart.schemas?.subjectsIn(rest, { typed: true }) ?? [], [] as string[]);
  // "What's due next week?" names no topic either: "due" matched "Rent due" of another month (`LIST_WORDS`).
  const noTopic = subjectIds.length === 0 && w.tokens.every((t) => LIST_WORDS.has(t));
  // "WHAT DO I HAVE AS OF TODAY?" is today's list (2026-12-26): with no topic, and not about the past, it keeps today's
  // window. Read through today, it listed everything ever told, and what is due today came last. "By today": `dueBy`.
  if (
    time !== null &&
    time.anchor === null &&
    time.said?.from === OPEN_START &&
    time.said.to === today &&
    noTopic &&
    /^as (?:of|at)\b/i.test(time.cue) &&
    !PAST_ASK.test(question)
  ) {
    window = { from: today, to: today };
    time = { ...time, said: window, window, stretch: 0 };
  }
  const subjects: { id: string; name: string }[] = [];
  const subjectScore = new Map<string, number>();
  const unit = Math.max(w.idfTotal, informativeness(1, storeSize), 1e-9);
  for (const s of subjectIds) {
    const members = safe(() => store.memoriesNaming(s), [] as string[]);
    const name = safe(() => ctx.counterpart.schemas?.aliasIndex().termsFor(s)?.name ?? null, null) ?? s;
    subjects.push({ id: s, name });
    if (members.length === 0) continue;
    const weight = Math.min(1, informativeness(members.length, storeSize) / unit);
    for (const m of members) subjectScore.set(m, Math.max(subjectScore.get(m) ?? 0, Math.max(weight, 0.05)));
  }
  // A soft word ("lately") filters nothing when the question asks something
  // besides time: its window becomes a preference (2026-10-20, from the
  // benchmark loss read; helps real recall too; lightly held, revisit).
  // "What happened lately?" asks for the window itself, and keeps it.
  let softWindow: DayWindow | null = null;
  if (time?.soft === true && window !== null && (w.tokens.length > 0 || subjectIds.length > 0)) {
    softWindow = window;
    window = null;
  }
  // ── a window still to come reads reminder dates too (`dueIn`) ──────────
  // Only a window the question named whose days as asked run past today, or
  // that is today itself ("what's on today"): a window wholly in the past is
  // read exactly as before. Not an anchor (it resolves to a past date), an
  // open end ("after 7/22", a cutoff on what happened, which would take every
  // pending reminder), a clock time or a soft word. Only the window's days
  // from today on: what was due before today is past, read by when it
  // happened or was learned, as ever.
  let againHeld: Map<string, number> | null = null;
  /** The moment a memory was last said again after it was forgotten, by id: few, read once. */
  const again = (id: string): number | undefined => {
    againHeld ??= new Map(safe(() => store.eventLog({ name: BROUGHT_BACK_EVENT, order: "asc" }), []).flatMap((e) => (e.ref === null ? [] : [[e.ref, e.at] as const])));
    return againHeld.get(id);
  };
  let repeatsHeld: Map<string, { anchor: string; rule: Recurrence }> | null = null;
  /** The repeating reminders, read once and only when a reminder date is read. */
  const repeats = (): Repeats => {
    if (repeatsHeld === null) {
      repeatsHeld = new Map();
      for (const r of safe(() => store.recurringMemories(), [])) repeatsHeld.set(r.id, { anchor: r.eventDate, rule: r.recurring });
    }
    return repeatsHeld;
  };
  const prospectiveTunables = withTunables({});
  /** An occurrence closed as done (`Prospective#closeOccurrence`): its window's firing row is `suppressed`. */
  const closedOccurrence = (id: string, occurrence: string, anchor: string, rule: Recurrence): boolean =>
    safe(() => {
      const key = recurringWindowAt(anchor, rule, occurrence, prospectiveTunables, id)?.key;
      return key !== undefined && store.prospectiveFor(id).some((p) => p.window_key === key && p.state === "suppressed");
    }, false);
  // The days AS ASKED, not stretched: a reminder has its day. A window that
  // ends today reads none ("this week" is a past question), unless it is
  // today alone.
  const said = time?.anchor === null && time.soft !== true && time.clock === null ? time.said : null;
  // Today alone reads them only when the question is not about the past
  // ("what's on today", not "what did I do today": second review of #815).
  // "By today" too: what is due today is due by then.
  const todayAhead = said !== null && said.to === today && (said.from === today || (said.from === OPEN_START && UNTIL_WORDS.test(time?.cue ?? ""))) && (list !== null || !PAST_ASK.test(question));
  const reachesAhead = said !== null && said.to !== OPEN_END && (said.to > today || todayAhead);
  const ahead: DayWindow | null = window !== null && said !== null && reachesAhead ? { from: said.from > today ? said.from : today, to: said.to } : null;
  /**
   * A TIME STILL TO COME ORDERS, A PAST ONE FILTERS (2026-12-26): a window that starts today or later ("next week",
   * "tomorrow", "what's on today") is when the plan is for, not when what bears on it was told. What is dated or due
   * then is the result; the best of what was told before follows, labelled (`fromBefore.ahead`), dated or not.
   */
  const planTime = ahead !== null && said !== null && said.from >= today;
  // The reader's fence, as the wake's own read with no host fence: what was written in this folder.
  const here = ctx.scope?.trim().replace(/\/+$/, "");
  const happenedOpts = here === undefined || here.length === 0 ? {} : { open: (r: { origin_scope: string | null }) => (r.origin_scope ?? "").trim().replace(/\/+$/, "") === here };
  /** Due today and already said done by a newer memory (`happenedAlready`, the wake's own read): not still to come. */
  const happened = (id: string): boolean => safe(() => happenedAlready(store, id, today, happenedOpts) !== null, false);
  // The current memory of a `changed` pair, by the one it settled over: an earlier
  // version's reminder date is not the reminder's any more (review of #815: a
  // reminder moved from 10-06 to 10-20 was listed under the week of 10-06).
  const allPairs = safe(() => store.contradictions({ limit: 100_000 }), [] as ContradictionRow[]);
  const pairs = allPairs.filter((p) => p.via === null && p.state !== "withdrawn");
  const nowOf = new Map<string, string>();
  for (const p of pairs) {
    if (p.state === "settled" && p.how === "changed" && p.over !== null && p.holds !== null) nowOf.set(p.over, p.holds);
  }
  // Overdue and still owed, as the wake's "Coming up" reads it (a week back, `GRACE_DAYS`), for a list of what is due by a day.
  const cues = list === null ? null : safe(() => ctx.counterpart.comingUp?.({ scope: ctx.scope ?? "", exportsFrom: () => true }) ?? null, null);
  const late = new Map([...(cues?.overdue ?? []), ...(cues?.otherFolders ?? []).filter((c) => c.past && c.owed)].map((c) => [c.id, c.due ?? ""]));
  const due =
    ahead === null ? undefined : (r: RecallRow): string | null => (nowOf.has(r.id) ? null : late.get(r.id) ?? dueIn(r, ahead, today, repeats(), closedOccurrence, happened));
  /**
   * What puts a row in the window. In that list: a day it is due, or the day it is for, when it is a plan or has no
   * status (then today's, or a day still ahead when it was told). A list of today alone also takes what was told today
   * with no day at all, planned or left open.
   */
  const placed = (r: RecallRow, w: DayWindow): TimeBy | null => {
    if (list === null) return inWindow(r, w, time?.clock ?? null, zone, chapterDates, due, again);
    if (due?.(r) != null) return "due";
    if (r.type !== "memory" || nowOf.has(r.id)) return null;
    const plan = PLAN_STATUSES.some((s) => s === r.status);
    const learned = learnedOf(r, zone) ?? "";
    if (r.occurred_on !== null) {
      const last = parseCalendarDate(r.occurred_on)?.last ?? "";
      return (plan || (r.status === null && (last > learned || last === today))) && calendarOverlaps(r.occurred_on, w.from, w.to) ? "event" : null;
    }
    if (w.to !== today || learned !== today || r.event_date !== null) return null;
    return plan || metaOf({ ...r, meta: store.row(r.id)?.meta ?? null })["unresolved"] === true ? "learned" : null;
  };
  /**
   * The reminder date a result's line names (`FactItem.due`): a one-off's as
   * stored; a repeat's occurrence — the one the window took it by, else the
   * next on or after today — never its anchor (a birthday's 1990).
   */
  const dueLine = (r: RecallRow, by: TimeBy | undefined): DueSaid | null => {
    if (r.event_date === null || r.event_date.length === 0) return null;
    const repeat = repeats().get(r.id);
    const missed = late.get(r.id);
    const overdue = missed === undefined ? {} : { overdue: true as const };
    if (repeat === undefined) return { date: r.event_date, ...overdue };
    const every = readableRecurrence(repeat.anchor, repeat.rule);
    const often = every === "" ? {} : { every };
    const taken = by === "due" && due !== undefined ? due(r) : null;
    const next = occurrenceBetween(repeat.anchor, repeat.rule, today, OPEN_END);
    // A REPEAT WHOSE LAST DAY JUST WENT BY, NOT DONE (2026-12-31): the wake's
    // "Coming up" says a yearly reminder for Dec 31, read on Jan 1, is a day
    // overdue; this line said "due 12-31", the one a year on. Now the one still
    // open is the date, with how late it is and when it next comes. One rule
    // with the wake: the window open today is the last occurrence's
    // (`recurringWindowAt`: its grace days, cut where the next one's lead
    // begins) and nobody closed it (`closedOccurrence`). A window that took the
    // row by a date still to come keeps that date.
    const open = taken === null ? safe(() => recurringWindowAt(repeat.anchor, repeat.rule, today, prospectiveTunables, r.id), null) : null;
    const owed = missed ?? (open !== null && open.eventDate < today && today <= open.closesOn && !closedOccurrence(r.id, open.eventDate, repeat.anchor, repeat.rule) ? open.eventDate : undefined);
    if (owed !== undefined && owed < today) {
      return { date: owed, ...often, overdue: true, overdueDays: Math.max(1, daysBetween(owed, today)), ...(next === null ? {} : { next }) };
    }
    return { date: missed ?? taken ?? next ?? r.event_date, ...often, ...overdue };
  };

  // A question that is only time asks for the window, and its meaning is
  // "what happened": the embedding of that would rank noise.
  const onlyTime = window !== null && (planTime ? noTopic : w.tokens.length === 0 && subjectIds.length === 0);
  const meaningScore = new Map<string, number>();
  let meaningCapped = false;
  if (ctx.vector !== null && ctx.vector.length > 0 && !onlyTime) {
    const hits = safe(() => store.nearestTo(ctx.vector as number[], FACTS_MEANING_CAP, { without: cardFacts }), []);
    const tuning = semanticTuning(ctx.counterpart.recall.tunables, safe(() => store.rankingIdentity(), null), "inline");
    const floor = tuning.floor;
    for (const h of hits) {
      if (h.score < floor) continue;
      meaningScore.set(h.id, floor >= 1 ? h.score : (h.score - floor) / (1 - floor));
    }
    const last = hits[hits.length - 1];
    meaningCapped = hits.length >= FACTS_MEANING_CAP && last !== undefined && last.score >= floor;
  }

  const pool = new Map<string, Candidate>();
  const add = (id: string, way: FactWay, score: number): void => {
    let c = pool.get(id);
    if (c === undefined) {
      c = { id, score: 0, ways: new Set(), foldedEarlier: new Map() };
      pool.set(id, c);
    }
    c.score += score;
    c.ways.add(way);
  };
  for (const [id, s] of w.scores) add(id, "words", s);
  for (const [id, s] of meaningScore) add(id, "meaning", s);
  for (const [id, s] of subjectScore) add(id, "subject", s);
  const datesHeld = new Map<string, readonly string[]>();
  const chapterDates = (id: string): readonly string[] => {
    const held = datesHeld.get(id);
    if (held !== undefined) return held;
    const dates = safe(
      () => chaptersOf(store.readProse(id).body).map((ch) => ch.date).filter((d): d is string => d !== null),
      [] as string[],
    );
    datesHeld.set(id, dates);
    return dates;
  };
  if (onlyTime && window !== null) {
    for (const [id, r] of rows) {
      if (r.type === "schema") continue;
      if (placed(r, window) !== null) add(id, "time", 0.1);
    }
  }
  /** Is this row the anchor session's own — its words, not the nightly run's? */
  const ofAnchorSession = (r: RecallRow): boolean => {
    if (anchorSession === null || nightlyMade(r) !== null) return false;
    const s = sessionOf(r);
    if (s === anchorSession) return true;
    // A note from before the server knew its session, placed by when it was
    // written: in this directory, inside the session's stretch and no other's.
    return s === UNBOUND_SESSION && anchorStretch !== null && placedIn(r, anchorStretch);
  };
  const considered = pool.size;

  // ── visibility, the window, the session ────────────────────────────────
  // Matches outside the window are held apart, not dropped: they are folded
  // and weighed as the results are, so the count says "N more match outside
  // it" in distinct facts, without the weak tail (review of #323).
  const beyond = new Map<string, Candidate>();
  for (const [id, c] of [...pool]) {
    const r = rows.get(id);
    if (r === undefined || neverAResult(r)) {
      pool.delete(id);
      continue;
    }
    if (window !== null) {
      const by = placed(r, window);
      if (by === null) {
        beyond.set(id, c);
        pool.delete(id);
        continue;
      }
      c.timeBy = by;
      c.ways.add("time");
    }
    if (ofAnchorSession(r)) {
      c.score += 1;
      c.ways.add("session");
    }
  }

  // ── a chapter and its own copy are one result: the chapter ─────────────
  const foldCopies = (into: Map<string, Candidate>): void => {
    for (const [id, c] of [...into]) {
      const r = rows.get(id) as RecallRow;
      if (r.type !== "memory" || r.source !== "episode" || r.origin_ref === null || !r.origin_ref.startsWith("epi_")) continue;
      const chapter = r.origin_ref;
      if (visible(chapter) === undefined) continue;
      const to = into.get(chapter) ?? { id: chapter, score: 0, ways: new Set<FactWay>(), foldedEarlier: new Map<string, number>(), ...(c.timeBy === undefined ? {} : { timeBy: c.timeBy }) };
      to.score = Math.max(to.score, c.score);
      for (const way of c.ways) to.ways.add(way);
      into.set(chapter, to);
      into.delete(id);
    }
  };

  // ── current first: an earlier version that matched brings its current one ──
  // (`pairs` and `nowOf` are read above, where the reminder dates are.)
  // A WINDOW WITH AN OPEN START AND A CLOSED END ("as of", "until", "by",
  // "before") never folds a version up to one dated after it (review of #904):
  // asked "as of Sep 5", a job changed in November is not the answer, so the
  // version the window holds stays the result (its line says `earlier — now
  // <id>`), and the later one is counted outside. Every other window ("last
  // week", "in September", "on <date>", an anchor, the last session) folds as
  // ever, the current version leading: there a time is often only a cue, and
  // the person wants the state now (coordinator's ruling, 2026-12-02).
  const capFold = window !== null && window.from === OPEN_START && window.to !== OPEN_END ? window : null;
  const foldEarlier = (into: Map<string, Candidate>, capped: DayWindow | null): void => {
    for (const [id, c] of [...into]) {
      let head = id;
      for (let i = 0; i < 8; i += 1) {
        const next = nowOf.get(head);
        if (next === undefined || visible(next) === undefined) break;
        const nextRow = rows.get(next);
        if (capped !== null && nextRow !== undefined && afterWindow(nextRow, capped, zone)) break;
        head = next;
      }
      if (head === id) continue;
      const to = into.get(head) ?? { id: head, score: 0, ways: new Set<FactWay>(), foldedEarlier: new Map<string, number>(), ...(c.timeBy === undefined ? {} : { timeBy: c.timeBy }) };
      to.score = Math.max(to.score, c.score);
      for (const way of c.ways) to.ways.add(way);
      to.foldedEarlier.set(id, Math.max(to.foldedEarlier.get(id) ?? 0, c.score));
      into.set(head, to);
      into.delete(id);
    }
  };
  foldCopies(pool);
  foldEarlier(pool, capFold);
  foldCopies(beyond);
  foldEarlier(beyond, null);
  // A fact the window brought in (its chapter, its current version) is not also outside it.
  // What it folds from outside is kept aside, for a window that turns out to filter nothing (`thin`).
  const outsideParts = new Map<string, ReadonlyMap<string, number>>();
  for (const id of pool.keys()) {
    const out = beyond.get(id);
    if (out !== undefined && out.foldedEarlier.size > 0) outsideParts.set(id, out.foldedEarlier);
    beyond.delete(id);
  }

  // ── the weak tail ───────────────────────────────────────────────────────
  // A LIVED MATCH'S BAR IS SET BY LIVED MATCHES (S1 fix, 2026-11-03): a starter
  // memory (`core/told.ts`) never pushes a lived match into the weak tail. On a
  // new store a seed that shares a question word ("own", "which") outscored a
  // lived note found by meaning alone five to one, and the note was cut as weak
  // before the order below could halve the seed (the single-binary smoke's
  // "which coffee maker do we own?"). A seed faces the whole pool's bar.
  let weak = 0;
  const told = (id: string): boolean => isTold(rows.get(id));
  const best = (m: ReadonlyMap<string, Candidate>, livedOnly = false): number => {
    let b = 0;
    for (const c of m.values()) if (c.score > b && !(livedOnly && told(c.id))) b = c.score;
    return b;
  };
  const top = best(pool);
  const topLived = best(pool, true);
  // The best match anywhere, in the window or not: what sets each bar outside it.
  const topAll = Math.max(top, best(beyond));
  const topAllLived = Math.max(topLived, best(beyond, true));
  if (!onlyTime && top > 0) {
    // FOR A TIME STILL TO COME that bar holds inside the window too (2026-12-26): what bears on the plan is mostly told
    // before it, so by the window's own best a memory of something else, dated then, led as the only match. One due
    // then is still listed, under "also due".
    const bars = planTime ? { all: topAll, lived: topAllLived } : { all: top, lived: topLived };
    for (const [id, c] of [...pool]) {
      if (c.score < FACTS_WEAK_FRACTION * (told(id) ? bars.all : bars.lived)) {
        const r = rows.get(id);
        if (!planTime || due === undefined || r === undefined || due(r) === null) weak += 1;
        pool.delete(id);
      }
    }
  }
  // Outside the window, by the same bars.
  let outside = 0;
  for (const c of beyond.values()) {
    const bar = told(c.id) ? topAll : topAllLived;
    if (onlyTime || bar <= 0 || c.score >= FACTS_WEAK_FRACTION * bar) outside += 1;
  }

  // ── a window that leaves almost nothing: no filter (`FACTS_THIN_INSIDE`) ──
  // What lay outside it above its bar joins the results; what is inside
  // leads (it gains the best score anywhere, so it ranks over every other).
  // A clock time with no day ("after 9 PM", read as today: `TimeAsk.bareClock`)
  // widens the same way as soon as today holds nothing then and another day does.
  let thin: { inside: number; outside: number; window: DayWindow; ids: string[] } | null = null;
  if (
    window !== null &&
    !onlyTime &&
    ahead === null &&
    window.from !== OPEN_START &&
    time?.anchor?.kind !== "session" &&
    // Only a window the system guessed: an event anchor, or a bare clock read as today. A day, a
    // range, a week or a month the person stated stays their fence, with the best few from before
    // it (review of #985 and its fix round: on the BEAM 100K replay most firings were stated days).
    // And a year written out ("born in 1987", "what did Orwell say in 1984": `TimeAsk.guessed`, review of #1216), which
    // is as often part of what is asked as when; like a bare clock it lifts as soon as it holds nothing and elsewhere does.
    (time?.anchor?.kind === "event" || time?.bareClock === true || time?.guessed === true) &&
    ((pool.size <= FACTS_THIN_INSIDE && outside >= FACTS_THIN_OUTSIDE) || ((time?.bareClock === true || time?.guessed === true) && pool.size === 0 && outside > 0))
  ) {
    thin = { inside: pool.size, outside, window, ids: [...pool.keys()] };
    for (const c of pool.values()) c.score += topAll;
    for (const [id, c] of beyond) {
      const bar = told(id) ? topAll : topAllLived;
      if (bar > 0 && c.score < FACTS_WEAK_FRACTION * bar) {
        weak += 1;
        continue;
      }
      pool.set(id, c);
    }
    beyond.clear();
    window = null;
    outside = 0;
  }

  // ── a soft word: the recent first, nothing filtered ─────────────────────
  // After the weak tail, so the bar is the matches' own; the ORDER only.
  if (softWindow !== null && top > 0) {
    for (const c of pool.values()) {
      const r = rows.get(c.id) as RecallRow;
      if (inWindow(r, softWindow, null, zone, chapterDates, undefined, again) === null) continue;
      c.score += FACTS_SOFT_RECENT_BONUS * top;
      c.ways.add("time");
    }
  }

  // ── nearer the edge, nearer the state asked about (HR2) ────────────────
  /**
   * A row's latest day at or before `edge`: its event date's last day, else a
   * chapter's latest dated heading, else when it was learned (a chapter: its
   * latest write). Null when it carries no day.
   */
  const dayNear = (r: RecallRow | undefined, edge: string): string | null => {
    if (r === undefined) return null;
    const clamp = (d: string): string => (d > edge ? edge : d);
    const c = r.occurred_on === null ? null : parseCalendarDate(r.occurred_on);
    if (c !== null) return clamp(c.first > edge ? c.first : c.last);
    if (r.type === "episode") {
      const heads = chapterDates(r.id).filter((d) => d <= edge);
      if (heads.length > 0) return heads.reduce((a, b) => (a > b ? a : b));
    }
    const first = r.created_at;
    if (first === null || first <= 0) return r.learned_on.length > 0 ? clamp(r.learned_on) : null;
    const last = r.type === "episode" && r.updated_at !== null ? Math.max(first, r.updated_at) : first;
    const back = again(r.id);
    const said = back === undefined ? null : localDate(back, zone);
    return said !== null && said <= edge ? said : clamp(localDate(last, zone));
  };
  /** Days from a row's `dayNear` to `edge`; null when it has none. */
  const daysTo = (r: RecallRow | undefined, edge: string): number | null => {
    const d = dayNear(r, edge);
    return d === null ? null : safe(() => daysBetween(d, edge), null);
  };
  // Inside "as of D" (an open start, a closed end; P-B): among comparable
  // matches the one nearest D leads, for the ORDER only (after the weak tail
  // is cut, as the soft word's), so a much stronger older match still wins.
  const cutoff =
    window !== null && window.from === OPEN_START && window.to !== OPEN_END && !onlyTime && /^as (?:of|at)\b/i.test(time?.cue ?? "")
      ? window.to
      : null;
  if (cutoff !== null && top > 0) {
    for (const c of pool.values()) {
      const d = daysTo(rows.get(c.id), cutoff);
      if (d !== null) c.lead = FACTS_EDGE_LEAD * top * edgeNearness(d);
    }
  }

  // ── faded, and the order ────────────────────────────────────────────────
  // One ranking: a faded match is ranked with the live ones by how strongly
  // it matched, and only labeled (revised 2026-10-10, see the header's FADED).
  const main: Candidate[] = [...pool.values()];
  const fadedIds = new Set<string>();
  for (const c of main) {
    const r = rows.get(c.id) as RecallRow;
    if (r.type !== "memory") continue;
    try {
      if (hasFaded(store.physicsOf(c.id), day)) fadedIds.add(c.id);
    } catch {
      // No physics row: not faded.
    }
  }
  const moment = (id: string): number => {
    const r = rows.get(id);
    return r === undefined ? 0 : (r.type === "episode" ? (r.updated_at ?? r.created_at ?? 0) : Math.max(r.created_at ?? 0, again(id) ?? 0));
  };
  // EVERY LIVED MATCH BEFORE EVERY STARTER ONE (S1 fix, ROADMAP 11-03; see
  // `core/told.ts`): whatever the scores, lived matches first, then the seeds,
  // each by its match. A seed is never dropped for a lived one either (the weak
  // tail above sets a lived match's bar from lived matches only).
  // A WINDOW STILL TO COME (review of #815): a question that is only such a
  // window lists by date, soonest first ("what's on next week").
  const dated = new Map<string, string>();
  const whenOf = (c: Candidate): string => {
    if (!(onlyTime && ahead !== null)) return "";
    const held = dated.get(c.id);
    if (held !== undefined) return held;
    const r = rows.get(c.id) as RecallRow;
    const d =
      c.timeBy === "due"
        ? (dueLine(r, "due")?.date ?? "")
        : c.timeBy === "event"
          ? (parseCalendarDate(r.occurred_on ?? "")?.first ?? "")
          : (learnedOf(r, zone) ?? "");
    // On one day, what is due or planned before what was only done or told then.
    const at = `${d} ${c.timeBy === "due" || PLAN_STATUSES.some((s) => s === r.status) ? "0" : "1"}`;
    dated.set(c.id, at);
    return at;
  };
  const byDate = (a: Candidate, b: Candidate): number => {
    const x = whenOf(a);
    const y = whenOf(b);
    return x < y ? -1 : x > y ? 1 : 0;
  };
  // A window with an open start ("as of", "until", "by"): of two matches that
  // tie, the one that happened later is nearer the state asked about (review
  // of #904), before when either was learned.
  const happenedOf = (c: Candidate): string =>
    window !== null && window.from === OPEN_START ? (parseCalendarDate(rows.get(c.id)?.occurred_on ?? "")?.first ?? "") : "";
  const lastHappened = (a: Candidate, b: Candidate): number => {
    const x = happenedOf(a);
    const y = happenedOf(b);
    return x > y ? -1 : x < y ? 1 : 0;
  };
  const order = (a: Candidate, b: Candidate): number =>
    (told(a.id) ? 1 : 0) - (told(b.id) ? 1 : 0) ||
    byDate(a, b) ||
    b.score + (b.lead ?? 0) - (a.score + (a.lead ?? 0)) ||
    lastHappened(a, b) ||
    moment(b.id) - moment(a.id) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  main.sort(order);

  // ── near-duplicates, walked in order as far as this page needs ─────────
  const bodies = new Map<string, { title: string | null; body: string }>();
  // A journal's, summary's or handoff's sentences about a deleted memory, left
  // out as the wake leaves them until the night cuts them (DEL1, DEL2).
  const pending = safe(() => pendingKeys(store), null);
  const read = (id: string): { title: string | null; body: string } | null => {
    const held = bodies.get(id);
    if (held !== undefined) return held;
    try {
      const doc = store.readProse(id);
      const got = { title: doc.title ?? null, body: pending === null ? doc.body : shownBody(store, id, doc.body, pending) };
      bodies.set(id, got);
      return got;
    } catch {
      return null;
    }
  };
  const kept: Candidate[] = [];
  /** Older than `overdue` reaches: still owed and not said done, a near-copy for the same day once. */
  const olderOpen = (): string[] => {
    const since = addDays(today, -prospectiveTunables.GRACE_DAYS);
    const past = [...rows.values()].flatMap((r) => {
      const last = r.event_date === null || nowOf.has(r.id) || neverAResult(r) || repeats().has(r.id) ? undefined : parseCalendarDate(r.event_date)?.last;
      return last === undefined || last >= since ? [] : [{ id: r.id, last, at: r.created_at ?? 0 }];
    });
    const heard: { last: string; words: Likeness }[] = [];
    return past.sort((a, b) => (a.last === b.last ? a.at - b.at : b.last.localeCompare(a.last))).flatMap(({ id, last }) => {
      const row = store.row(id);
      if (row === undefined || row.band === "identity" || !owedOf(row)) return [];
      const doc = happenedAlready(store, id, today) === null ? read(id) : null;
      const words = doc === null ? null : likeness(doc);
      if (words === null || heard.some((h) => h.last === last && alike(h.words, words) >= FACTS_NEAR_DUPLICATE)) return [];
      heard.push({ last, words });
      return [id];
    });
  };
  const older = list === null || page !== 1 ? [] : safe(olderOpen, []);
  const keptLikeness: Likeness[] = [];
  // "SAME AS" LINKS (S2, 2026-12-20): both memories stay, and a link never
  // hides words. A matched memory linked to a result already kept is never
  // left out as a near-duplicate: it is a result of its own, each marked
  // "same as", and the two sit together when they fall on one page
  // (`sameTogether`). Only a true near-copy folds (`sameWordsExactly`): the
  // same words in the same order, the same title, speaker, status and dates;
  // it is named under the result ("also heard via"), its words being there.
  const sameOf = safe(() => store.sameLinksOf(main.map((c) => c.id)), new Map<string, SameLink[]>());
  const keptIds = new Set<string>();
  /** What a fold compares beside the words: the row's facts and whether it is an open item. */
  const foldFacts = (id: string): (RecallRow & { readonly open: boolean }) | undefined => {
    const r = rows.get(id);
    if (r === undefined) return undefined;
    let open = false;
    try {
      open = (JSON.parse(store.row(id)?.meta ?? "{}") as Record<string, unknown>)["unresolved"] === true;
    } catch {
      open = false;
    }
    return { ...r, open };
  };
  /** Result id -> the linked near-copies folded under it. */
  const foldedUnder = new Map<string, string[]>();
  let duplicates = 0;
  let unreadable = 0;
  // This page and its title tail (`FACTS_TAIL_SIZE`; 2026-10-20, from the
  // benchmark loss read; helps real recall too; lightly held, revisit). The
  // walk goes the tail's length deeper, so `matched` below has checked those
  // for near-duplicates too; the order, and so every page, is unchanged.
  const need = page * FACTS_PAGE_SIZE + FACTS_TAIL_SIZE;
  let walked = 0;
  for (const c of main) {
    if (kept.length >= need) break;
    walked += 1;
    const doc = read(c.id);
    if (doc === null) {
      unreadable += 1;
      continue;
    }
    const toks = likeness(doc);
    const partner = (sameOf.get(c.id) ?? []).find((l) => keptIds.has(l.other));
    if (partner !== undefined) {
      const other = read(partner.other);
      if (other !== null && sameWordsExactly(other, doc, foldFacts(partner.other), foldFacts(c.id))) {
        // The original (the earlier written) is the head; the later telling is named under it.
        const k = partner.other;
        const at = (id: string): number => rows.get(id)?.created_at ?? 0;
        const i = kept.findIndex((x) => x.id === k);
        if (i >= 0 && at(c.id) < at(k)) {
          kept[i] = c;
          keptIds.delete(k);
          keptIds.add(c.id);
          foldedUnder.set(c.id, [k, ...(foldedUnder.get(k) ?? [])]);
          foldedUnder.delete(k);
        } else {
          foldedUnder.set(k, [...(foldedUnder.get(k) ?? []), c.id]);
        }
        continue;
      }
      kept.push(c);
      keptLikeness.push(toks);
      keptIds.add(c.id);
      continue;
    }
    if (keptLikeness.some((k) => alike(k, toks) >= FACTS_NEAR_DUPLICATE)) {
      duplicates += 1;
      continue;
    }
    kept.push(c);
    keptLikeness.push(toks);
    keptIds.add(c.id);
  }
  const matched = kept.length + (main.length - walked);
  if (unreadable > 0) blocked("unreadable");
  if (duplicates > 0) blockedBy["near-duplicate"] = duplicates;
  if (weak > 0) blockedBy["weak"] = weak;
  if (outside > 0) blockedBy["outside-window"] = outside;

  const shown = sameTogether(kept.slice((page - 1) * FACTS_PAGE_SIZE, page * FACTS_PAGE_SIZE), sameOf);
  const pages = Math.max(1, Math.ceil(matched / FACTS_PAGE_SIZE));
  // Faded among the matched: those kept, and those past the walk (not yet
  // checked for near-duplicates, as `matched` counts them).
  const fadedMatched = [...kept, ...main.slice(walked)].filter((c) => fadedIds.has(c.id)).length;

  /**
   * May this asker be told this id exists? A pair line names its other side
   * (`disagrees with mem_…`, `now mem_…`): a removed memory is not named, as
   * a list never shows it (review of #323).
   */
  const canName = (id: string): boolean => !denied.has(id);
  const shownIds = new Set(shown.map((c) => c.id));
  // ── the folded memory that matched, under its summary (`facts-part.ts`) ──
  // From the matches already scored, by the page's own weak bar, and only those
  // `ok` takes: a page's own were all inside its window. A question that is only
  // a time asked for no words, so it gets none.
  let finder: ReturnType<typeof partFinder> | null = null;
  /** The share of the question's words a memory outside the index says, by their weight. */
  const wordsIn = (id: string): number => {
    const doc = read(id);
    const said = new Set(contentTokens(`${doc?.title ?? ""} ${doc?.body ?? ""}`).map(stemTerm));
    let sum = 0;
    for (const [term, weight] of w.weights) if (said.has(term)) sum += weight;
    return w.idfTotal > 0 ? sum / w.idfTotal : 0;
  };
  const withPart = (item: FactItem, c: Candidate, ok?: (r: RecallRow) => boolean): FactItem => {
    if (onlyTime || !ctx.counterpart.recall.tunables.FACTS_FOLD_PART) return item;
    const inside = pool.has(c.id) && thin === null;
    const matched = new Map<string, number>();
    for (const [id, score] of [...(thin === null ? [] : (outsideParts.get(c.id) ?? [])), ...c.foldedEarlier]) {
      const r = rows.get(id);
      const bar = inside ? topLived : topAllLived;
      if (r !== undefined && score >= FACTS_WEAK_FRACTION * bar && ok?.(r) !== false) matched.set(id, score);
    }
    if (matched.size === 0) return item;
    finder ??= partFinder({ store, pairs: allPairs, nowOf, rows, denied, read, learnedOf: (r) => learnedOf(r, zone), readerOf: (id) => readerOf(store.row(id)), weights: w.weights, ...(ctx.mayShow === undefined ? {} : { mayShow: ctx.mayShow }) });
    const within = (id: string): boolean => {
      const r = rows.get(id) ?? (denied.has(id) ? undefined : (store.row(id) as RecallRow | undefined));
      return r !== undefined && (ok === undefined ? window === null || placed(r, window) !== null : ok(r));
    };
    const part = finder(c.id, matched, new Set(item.earlier.flatMap((e) => (e.id === undefined ? [] : [e.id]))), {
      score: (id) => {
        // One changed since stands under its newer word, and one corrected is in no index: weighed here by the same words.
        const live = rows.get(id);
        if (!within(id)) return null;
        const score = (live === undefined ? wordsIn(id) : (w.scores.get(id) ?? 0)) + (meaningScore.get(id) ?? 0) + (subjectScore.get(id) ?? 0);
        return score > 0 && score >= FACTS_WEAK_FRACTION * (inside ? topLived : topAllLived) ? score : null;
      },
      within,
    });
    return part === null ? item : { ...item, part };
  };
  const memories = shown.map((c) =>
    withSameLinks(
      withPart(factItem(ctx, c, rows.get(c.id) as RecallRow, read(c.id) as { title: string | null; body: string }, pairs, w.tokens, w.weights, today, zone, window, canName, fadedIds.has(c.id), dueLine(rows.get(c.id) as RecallRow, c.timeBy)), c),
      sameOf.get(c.id) ?? [],
      foldedUnder.get(c.id) ?? [],
      shownIds,
      (id) => (canName(id) && rows.has(id) ? rows.get(id) : undefined),
    ),
  );
  // ── the best of what came before the window (TW1, 2026-12-02) ─────────
  // A window that filters keeps its few best matches from BEFORE it in sight:
  // asked about a time, a person answers from it and still knows what came
  // before ("what might she enjoy after the move?" turns on what she said she
  // liked before it). Only those that would have ranked among the window's
  // top `FACTS_FROM_BEFORE_SIZE` had it been lifted — every one when the window
  // holds fewer than that, none when it holds that many stronger ones — and
  // only those above the bar the outside count uses. From after the window,
  // nothing: "as of", "until" and "before" ask for the state then. Shown after
  // the results under their own label; never counted in `matched`, never one
  // of the page's results. Page 1 only.
  const before: FactItem[] = [];
  let beforeOf = 0;
  /** The block holds the best few from AFTER the window (P4(ii)), not before it. */
  let after = false;
  /** The block holds the best few told before a window still to come that holds nothing. */
  let toldAhead = false;
  // ── a stated time before anything remembered (HR2, OM10's P-E) ─────────
  // "Is my birth date 1982-10-08?" opened a window in 1982 on a store that
  // begins in 2025: nothing can be inside it, so the fence said nothing and
  // the answer was empty. A day, range, week or month the person stated that
  // ends before the store's first dated day, holding no match, says so and
  // shows its best few matches outside it, labeled (`fromBefore.early`).
  // Not a question that is only time ("what happened in 2019?": the honest
  // answer is nothing), an anchor, a soft word, a cutoff with an open start,
  // or a window still to come. The first day is read from day-precision dates
  // on the fields a past window reads (event, learned, a chapter's headings; not
  // a reminder date, which a past window does not read: a birthday reminder
  // anchored in 1990 is no memory from 1990): a year-only date, or none, is
  // never the first.
  let early: string | null = null;
  if (
    window !== null &&
    page === 1 &&
    !onlyTime &&
    ahead === null &&
    pool.size === 0 &&
    outside > 0 &&
    time !== null &&
    time.anchor === null &&
    time.soft !== true &&
    time.clock === null &&
    window.from !== OPEN_START
  ) {
    let first: string | null = null;
    const consider = (d: string | null | undefined): void => {
      if (d === null || d === undefined || d.length === 0) return;
      const c = parseCalendarDate(d);
      if (c === null || (c.precision !== "day" && c.precision !== "range")) return;
      if (first === null || c.first < first) first = c.first;
    };
    for (const r of rows.values()) {
      if (neverAResult(r)) continue;
      consider(r.occurred_on);
      consider(learnedOf(r, zone));
      if (r.type === "episode") for (const d of chapterDates(r.id)) consider(d);
    }
    // (Assigned in `consider`, which the narrowing does not follow.)
    const firstDay = first as string | null;
    if (firstDay !== null && window.to < firstDay) early = firstDay;
  }
  if (early !== null) {
    const picks: Candidate[] = [];
    for (const c of [...beyond.values()].sort(order)) {
      const weakBar = told(c.id) ? topAll : topAllLived;
      if (weakBar > 0 && c.score < FACTS_WEAK_FRACTION * weakBar) continue;
      beforeOf += 1;
      if (picks.length >= FACTS_FROM_BEFORE_SIZE) continue;
      const doc = read(c.id);
      if (doc === null) continue;
      const toks = likeness(doc);
      if (keptLikeness.some((k) => alike(k, toks) >= FACTS_NEAR_DUPLICATE)) continue;
      keptLikeness.push(toks);
      picks.push(c);
    }
    for (const c of picks) {
      const r = rows.get(c.id) as RecallRow;
      const faded = r.type === "memory" && safe(() => hasFaded(store.physicsOf(c.id), day), false);
      before.push(withPart(factItem(ctx, c, r, read(c.id) as { title: string | null; body: string }, pairs, w.tokens, w.weights, today, zone, null, canName, faded, dueLine(r, undefined)), c));
    }
  }
  // Not for a window that reaches past today ("next week", "what's on today", "in December" asked in mid-December):
  // a time still to come has its own block, below.
  if (early === null && window !== null && ahead === null && !onlyTime && page === 1 && outside > 0) {
    const firstK = kept.slice(0, FACTS_FROM_BEFORE_SIZE);
    const rankBar = firstK.length < FACTS_FROM_BEFORE_SIZE ? 0 : Math.min(...firstK.map((c) => c.score));
    // AN OPEN END ("after D", "since D"; HR2, OM10's P-A2): the state at the
    // window's edge is what the question builds on. TW1's best few stay as
    // chosen (old stated preferences stay in sight); then more, ranked by a
    // blend of match and nearness to the edge (`FACTS_BEFORE_EDGE_WEIGHT`),
    // up to `FACTS_FROM_BEFORE_OPEN_SIZE` in all, above half TW1's bar; the block
    // is shown in the blend's order, those added at 300 (`FactItem.edge`). Every
    // other window (a day, a range, a week, a month) keeps TW1's block.
    const openEnded = time !== null && time.anchor === null && window.from !== OPEN_START && (window.to === OPEN_END || /^since\b/i.test(time.cue));
    const edge = addDays(window.from, -1);
    const blend = new Map<string, number>();
    const blended = (c: Candidate): number => {
      let b = blend.get(c.id);
      if (b === undefined) {
        const d = daysTo(rows.get(c.id), edge);
        b = c.score + (d === null ? 0 : FACTS_BEFORE_EDGE_WEIGHT * topAll * edgeNearness(d));
        blend.set(c.id, b);
      }
      return b;
    };
    const byBlend = (a: Candidate, b: Candidate): number => (told(a.id) ? 1 : 0) - (told(b.id) ? 1 : 0) || blended(b) - blended(a) || order(a, b);
    const picks: Candidate[] = [];
    const eligible = (c: Candidate): boolean => {
      const weakBar = told(c.id) ? topAll : topAllLived;
      if (weakBar > 0 && c.score < FACTS_WEAK_FRACTION * weakBar) return false;
      return beforeWindow(rows.get(c.id) as RecallRow, window, zone, chapterDates, repeats);
    };
    const byScore = [...beyond.values()].filter(eligible).sort(order);
    // Counted whether shown or not: the label's "of" is what lies before the window.
    beforeOf = byScore.length;
    const take = (list: readonly Candidate[], upTo: number, over: number): void => {
      for (const c of list) {
        if (picks.length >= upTo) return;
        if (c.score <= over || picks.includes(c)) continue;
        const doc = read(c.id);
        if (doc === null) continue;
        const toks = likeness(doc);
        if (keptLikeness.some((k) => alike(k, toks) >= FACTS_NEAR_DUPLICATE)) continue;
        keptLikeness.push(toks);
        picks.push(c);
      }
    };
    // TW1's picks, as ever; then, for an open end, more by the blend, shown in its order.
    take(byScore, FACTS_FROM_BEFORE_SIZE, rankBar);
    const tw1 = new Set(picks);
    if (openEnded) {
      take([...byScore].sort(byBlend), FACTS_FROM_BEFORE_OPEN_SIZE, FACTS_BEFORE_OPEN_BAR * rankBar);
      picks.sort(byBlend);
    }
    // ── nothing inside, nothing before: the best few AFTER it (OM27-A, P4(ii)) ──
    // A stated window (a day, a range, a week, a month) that holds no match
    // and has none before it, with matches after it, showed "Nothing matched"
    // over every one of them (BEAM Bl092: 78 matches, all after the window).
    // P-E's "nothing is dated that early" covers it only when the window ends
    // before the store's first dated day, which one unrelated early row
    // blocks. Its best `FACTS_FROM_BEFORE_SIZE` from after the window are
    // shown under a label that says plainly none is from the time asked
    // (`fromBefore.after`); never results, never in `matched`. Not an open
    // start or end ("until", "before", "as of", "after", "since" ask for the
    // state then), an anchor, a soft word or a clock.
    if (
      byScore.length === 0 &&
      matched === 0 &&
      time !== null &&
      time.anchor === null &&
      time.soft !== true &&
      time.clock === null &&
      window.from !== OPEN_START &&
      window.to !== OPEN_END &&
      !/^since\b/i.test(time.cue)
    ) {
      const later = [...beyond.values()]
        .filter((c) => {
          const weakBar = told(c.id) ? topAll : topAllLived;
          if (weakBar > 0 && c.score < FACTS_WEAK_FRACTION * weakBar) return false;
          return afterWindow(rows.get(c.id) as RecallRow, window, zone);
        })
        .sort(order);
      if (later.length > 0) {
        beforeOf = later.length;
        after = true;
        take(later, FACTS_FROM_BEFORE_SIZE, 0);
        // Shown whole, as TW1's picks are (not an open end's additions).
        for (const c of picks) tw1.add(c);
      }
    }
    for (const c of picks) {
      const r = rows.get(c.id) as RecallRow;
      const faded = r.type === "memory" && safe(() => hasFaded(store.physicsOf(c.id), day), false);
      const fenced = window;
      // As the block's own label: nothing under it from the other side of the window.
      const item = withPart(factItem(ctx, c, r, read(c.id) as { title: string | null; body: string }, pairs, w.tokens, w.weights, today, zone, null, canName, faded, dueLine(r, undefined)), c, (x) =>
        after ? afterWindow(x, fenced, zone) : beforeWindow(x, fenced, zone, chapterDates, repeats),
      );
      before.push(tw1.has(c) ? item : { ...item, edge: true });
    }
  }
  // ── a time still to come: what was told before it (OM27-A, widened 2026-12-26) ──
  // "What should I cook next week?" is answered by tastes told in March, and
  // "the conference starting January 20" by a plan dated the day it was TOLD:
  // neither lies in the coming window, and one row that did used to hide them.
  // The best `FACTS_FROM_BEFORE_OPEN_SIZE` told before the window follow what is
  // in it, under their own label, never as results, page 1 only, and only for a
  // stated window (no anchor, soft word or clock) with topic words. A row with a
  // reminder date on or after the window's first day, or a repeat, is never one
  // (`beforeWindow`): that is what made #904 turn the before-block off for windows
  // to come (a reminder due after the window read as an answer).
  if (
    early === null &&
    before.length === 0 &&
    window !== null &&
    ahead !== null &&
    // A window that began before today ("in December", asked in it) may ask about the past: only when it holds nothing,
    // or when the question is not about the past ("my goals this year", asked in January: most of what bears on them
    // was told in December; 2026-12-31).
    (planTime || matched === 0 || !PAST_ASK.test(question)) &&
    !onlyTime &&
    page === 1 &&
    outside > 0 &&
    w.tokens.length > 0 &&
    time !== null &&
    time.anchor === null &&
    time.soft !== true &&
    time.clock === null
  ) {
    const fenced = window;
    const earlier = [...beyond.values()]
      .filter((c) => {
        const weakBar = told(c.id) ? topAll : topAllLived;
        if (weakBar > 0 && c.score < FACTS_WEAK_FRACTION * weakBar) return false;
        return beforeWindow(rows.get(c.id) as RecallRow, fenced, zone, chapterDates, repeats);
      })
      .sort(order);
    const picks: Candidate[] = [];
    for (const c of earlier) {
      if (picks.length >= (planTime ? FACTS_FROM_BEFORE_OPEN_SIZE : FACTS_FROM_BEFORE_SIZE)) break;
      const doc = read(c.id);
      if (doc === null) continue;
      const toks = likeness(doc);
      if (keptLikeness.some((k) => alike(k, toks) >= FACTS_NEAR_DUPLICATE)) continue;
      keptLikeness.push(toks);
      picks.push(c);
    }
    if (picks.length > 0) {
      beforeOf = earlier.length;
      toldAhead = true;
      for (const c of picks) {
        const r = rows.get(c.id) as RecallRow;
        const faded = r.type === "memory" && safe(() => hasFaded(store.physicsOf(c.id), day), false);
        before.push(withPart(factItem(ctx, c, r, read(c.id) as { title: string | null; body: string }, pairs, w.tokens, w.weights, today, zone, null, canName, faded, dueLine(r, undefined)), c, (x) => beforeWindow(x, fenced, zone, chapterDates, repeats)));
      }
    }
  }
  // "WHAT ARE MY PLANS NEXT WEEK?" (2026-12-27): a plan told with no date ("dinner next Thursday with Omar") may be for
  // then, and the list of what is dated can't hold it. After that list, labelled: status `planned` (an open question
  // or a proposal is no plan yet), or with none, a word of the question.
  const undated = onlyTime && ahead !== null && page === 1 && w.tokens.some((t) => t !== "due");
  if (undated) {
    const plans = [...rows.values()]
      .filter((r) => r.type === "memory" && r.occurred_on === null && r.event_date === null && !pool.has(r.id) && !nowOf.has(r.id) && !isTold(r))
      .filter((r) => r.status === "planned" || (r.status === null && w.scores.has(r.id)))
      .filter((r) => metaOf({ ...r, meta: store.row(r.id)?.meta ?? null })["unresolved"] !== false)
      .sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0));
    beforeOf = plans.length;
    toldAhead = plans.length > 0;
    for (const r of plans) {
      const doc = before.length < FACTS_FROM_BEFORE_OPEN_SIZE ? read(r.id) : null;
      if (doc === null || keptLikeness.some((k) => alike(k, likeness(doc)) >= FACTS_NEAR_DUPLICATE)) continue;
      keptLikeness.push(likeness(doc));
      const c: Candidate = { id: r.id, score: 0, ways: new Set(w.scores.has(r.id) ? (["words"] as const) : []), foldedEarlier: new Map() };
      before.push(factItem(ctx, c, r, doc, pairs, w.tokens, w.weights, today, zone, null, canName, safe(() => hasFaded(store.physicsOf(r.id), day), false), null));
    }
  }
  // The title tail: the next matches, one line each, from what the walk kept.
  const tail: FactTailItem[] = kept.slice(page * FACTS_PAGE_SIZE, page * FACTS_PAGE_SIZE + FACTS_TAIL_SIZE).map((c) => {
    const r = rows.get(c.id) as RecallRow;
    const doc = read(c.id) as { title: string | null; body: string };
    const title = shownTitle(r.title ?? doc.title);
    const journal = r.type === "episode";
    const event = journal ? null : (r.occurred_on ?? null);
    // As `factItem` reads it: changed over, and a head after it, named when it may be.
    const over = pairs.some((p) => p.state === "settled" && p.how === "changed" && p.over === c.id && p.holds !== null);
    const after = over ? labelHead(store, c.id) : null;
    const head = after?.id ?? null;
    // Taken by its reminder date: that date, said as one (`due 10-15`), not when it was learned.
    const dueOn = c.timeBy === "due" ? (dueLine(r, c.timeBy)?.date ?? null) : null;
    return {
      id: c.id,
      line: plainLine(title !== null && title.trim().length > 0 ? title : doc.body, FACTS_TAIL_TITLE_CHARS),
      date: dueOn ?? (event !== null && event.length > 0 ? event : learnedOf(r, zone)),
      ...(dueOn === null ? {} : { due: true as const, ...(late.has(c.id) ? { overdue: true as const } : {}) }),
      journal,
      faded: fadedIds.has(c.id),
      ...(head === null ? {} : { now: after?.erased === true ? "erased" : canName(head) ? head : "a later version", ...(after?.erased === true ? { nowErased: true as const } : after?.faded === true ? { nowFaded: true as const } : after?.folded === true ? { folded: true as const } : {}) }),
    };
  });

  // ── also due in this window (2026-11-13, after #815) ───────────────────
  // A window still to come, asked with topic words, filters what the words
  // and the meaning reached; a reminder in the window that neither reached
  // was never offered (the wren run's vet, 106th by meaning). Listed apart,
  // by date, from the dated rows themselves: never a match, never counted,
  // never credited. Page 1 only: it is about the window, not the ranking.
  let alsoDue: FactsResult["alsoDue"];
  if (ahead !== null && due !== undefined && !onlyTime && page === 1) {
    // Every match is out of it, whatever page it is on, and every near-duplicate
    // the walk left out, and what each folds (review of #817): `main` holds them
    // all, matched and duplicate alike.
    const listed = new Set<string>();
    for (const c of main) {
      listed.add(c.id);
      for (const e of c.foldedEarlier.keys()) listed.add(e);
    }
    const ids = new Set<string>(safe(() => store.datedMemories(ahead.from, ahead.to).map((d) => d.id), [] as string[]));
    for (const id of repeats().keys()) ids.add(id);
    const found: { id: string; line: string; due: string; every?: string }[] = [];
    for (const id of ids) {
      if (listed.has(id)) continue;
      const r = rows.get(id);
      if (r === undefined || r.type !== "memory" || neverAResult(r)) continue;
      const on = due(r);
      if (on === null) continue;
      const shape = dueLine(r, "due");
      const title = r.title !== null && r.title.trim().length > 0 ? (shownTitle(r.title) ?? r.title) : (read(id)?.body ?? "");
      found.push({ id, line: plainLine(title, FACTS_ALSO_DUE_TITLE_CHARS), due: on, ...(shape?.every === undefined ? {} : { every: shape.every }) });
    }
    // A day first, by date; a month or a range after, by its first day (review
    // of #817: "2026-10" sorted by the 1st headed every October list).
    const first = (d: string): string => parseCalendarDate(d)?.first ?? d;
    const isDayDate = (d: string): number => (parseCalendarDate(d)?.precision === "day" ? 0 : 1);
    found.sort((a, b) => isDayDate(a.due) - isDayDate(b.due) || first(a.due).localeCompare(first(b.due)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    if (found.length > 0) alsoDue = { items: found.slice(0, FACTS_ALSO_DUE_SIZE), more: Math.max(0, found.length - FACTS_ALSO_DUE_SIZE) };
  }

  return {
    mode: "facts",
    reason: matched === 0 ? "nothing-came" : "answered",
    semantic: ctx.vector !== null && ctx.vector.length > 0 ? "in-line" : ctx.semantic,
    matched,
    page,
    pages,
    memories,
    ...(before.length === 0 ? {} : { fromBefore: { items: before, of: beforeOf, ...(early === null ? {} : { early }), ...(after ? { after: true as const } : {}), ...(toldAhead ? { ahead: true as const } : {}), ...(undated ? { undated: true as const } : {}) } }),
    tail,
    ...(alsoDue === undefined ? {} : { alsoDue }),
    faded: fadedMatched,
    weak,
    duplicates,
    meaningCapped,
    time:
      time === null
        ? null
        : {
            cue: time.cue,
            said: anchor !== undefined ? (thin?.window ?? window) : time.said,
            window,
            stretch: anchor?.kind === "event" && anchor.date !== null ? FACTS_ANCHOR_DAYS : time.stretch,
            ...(anchor === undefined ? {} : { anchor }),
            outside,
            ...(list === null ? {} : { dueBy: true as const, ...(list.event === undefined ? {} : { beforeEvent: list.event }) }),
            ...(older.length === 0 ? {} : { olderOpen: { of: older.length, ids: older.slice(0, FACTS_OLDER_IDS) } }),
            ...(softWindow === null ? {} : { soft: true as const }),
            ...(thin === null
              ? {}
              : { thin: { inside: thin.inside, outside: thin.outside, ids: thin.ids, ...(time.clock === null ? {} : { clock: time.clock }) } }),
          },
    subjects,
    considered,
    storeSize,
    blockedBy,
    today,
  };
}

/** One result, with its labeled lines' fields filled. */
function factItem(
  ctx: FactsContext,
  c: Candidate,
  row: RecallRow,
  doc: { title: string | null; body: string },
  pairs: readonly ContradictionRow[],
  tokens: readonly string[],
  weights: ReadonlyMap<string, number>,
  today: string,
  zone: string,
  window: DayWindow | null,
  canName: (id: string) => boolean,
  faded: boolean,
  due: DueSaid | null,
): FactItem {
  const store = ctx.counterpart.store.asShown();
  const journal = row.type === "episode";
  let text = doc.body;
  let chapter: FactItem["chapter"];
  if (journal) {
    // The chapter the question's words reach most, else the first — among
    // the chapters dated inside the question's window, when it named one and
    // any are.
    const all = chaptersOf(doc.body);
    if (all.length > 1) {
      const dated = window === null ? [] : all.map((ch, i) => ({ ch, i })).filter(({ ch }) => ch.date !== null && ch.date >= window.from && ch.date <= window.to);
      const among = dated.length > 0 ? dated : all.map((ch, i) => ({ ch, i }));
      let best = among[0]?.i ?? 0;
      let bestHits = -1;
      for (const { ch, i } of among) {
        const toks = new Set(tokenize(ch.text));
        const hits = tokens.filter((t) => toks.has(t)).length;
        if (hits > bestHits) {
          best = i;
          bestHits = hits;
        }
      }
      text = all[best]?.text ?? doc.body;
      chapter = { n: best + 1, of: all.length };
    }
  }
  const flat = flattenKeepingBreaks(text.replace(/^[ \t]*#{1,6}[ \t]+/gm, ""));
  // The part the question's words reach, when that is past the head (QX1).
  // Whole up to `FACTS_WHOLE_CHARS`, a journal chapter 300 (LC1); the 300
  // excerpt kept beside a longer one for an answer short of room.
  const excerpt = focusWithRequest(flat, weights, journal ? RECALL_EXCERPT_CHARS : FACTS_WHOLE_CHARS, row.title ?? doc.title);
  const body = unbroken(excerpt.text);
  const short = !journal && body.length > RECALL_EXCERPT_CHARS ? focusWithRequest(flat, weights, RECALL_EXCERPT_CHARS, row.title ?? doc.title) : null;
  // And those between them: made from the whole words like the others, never cut from the 700, which may hold its match past 600.
  const middle = journal ? [] : FACTS_MIDDLE_CHARS.filter((n) => flat.length > n).map((n) => [n, cutOf(focusWithRequest(flat, weights, n, row.title ?? doc.title))] as const);
  const parts = provenanceParts(store, c.id, ctx.sessionId, ctx.counterpart.spans);
  const learned = learnedOf(row, zone);
  const lastWritten = journal && row.updated_at !== null ? localDate(row.updated_at, zone) : null;
  const learnedAt = !journal && row.created_at !== null && row.created_at > 0 ? localTime(row.created_at, zone).slice(0, 5) : "";

  // Earlier: in-place versions whose words differ, then `changed` pairs it holds.
  const earlier: EarlierVersion[] = [];
  const all = safe(() => store.versions(c.id), []);
  // NOTHING FROM BEFORE A CUT (DEL1, DEL2): a version a deleted memory's cut
  // kept holds the words or the title it took, and so may any before it.
  let lastCut = -1;
  all.forEach((v, i) => {
    if (v.reason === MENTION_CUT_REVISE_REASON || v.reason === TITLE_CUT_REASON) lastCut = i;
  });
  const versions = all.slice(lastCut + 1).filter((v) => v.reason !== TITLE_RESTORE_REASON);
  // The stored words, beside the shown ones: a version that differs only by what the reader leaves out is no earlier reading.
  const stored = safe(() => store.row(c.id)?.body ?? doc.body, doc.body);
  for (const v of [...versions].reverse()) {
    // A journal's own appends are not earlier readings of it: each is the
    // current body's prefix (`episode-append` was listed until 2026-10-15),
    // and since then an append keeps no version at all (`store#appendBody`).
    if (v.body.length === 0 || v.body === doc.body || v.body === stored || v.reason === "episode-chapter" || v.reason === "episode-append") continue;
    earlier.push({
      text: plainLine(v.title ?? v.body, 60),
      learned: v.learned_on.length > 0 ? v.learned_on : null,
      changed: v.archived_at > 0 ? localDate(v.archived_at, zone) : null,
    });
  }
  // When an earlier one happened, where this one's own line doesn't already say it.
  const happenedThen = (o: { occurred_on?: string | null; status?: string | null }): Pick<EarlierVersion, "happened"> =>
    (o.occurred_on ?? null) === null || o.occurred_on === row.occurred_on ? {} : { happened: { on: o.occurred_on as string, word: happenedWord(o.status ?? null) } };
  let corrected = 0;
  const wrong: (CorrectedVersion & { reached: number })[] = [];
  const asked = new Set(tokens);
  const standing: string[] = [];
  let now: string | undefined;
  let changedOver = false;
  for (const p of pairs) {
    if (p.a !== c.id && p.b !== c.id) continue;
    const other = p.a === c.id ? p.b : p.a;
    if (p.state === "settled" && p.how === "changed" && p.holds === c.id && p.over !== null) {
      const o = store.row(p.over);
      if (o === undefined || !canName(p.over)) continue;
      earlier.push({
        text: plainLine(o.title ?? o.body, 60),
        learned: o.learned_on.length > 0 ? o.learned_on : null,
        ...(isFoldPair(p) ? {} : happenedThen(o)),
        changed: localDate(p.updated_at, zone),
        id: p.over,
        ...(isFoldPair(p) ? { folded: true as const } : {}),
      });
    } else if (p.state === "settled" && p.how === "changed" && p.over === c.id && p.holds !== null) {
      changedOver = true;
    } else if (p.state === "settled" && p.how === "corrected" && p.holds === c.id) {
      corrected += 1;
      // Named so it can be opened by id: counted, but not named, when this
      // asker may not be told of it or nothing of it is left to read.
      const over = p.over;
      const o = over === null ? undefined : safe(() => store.row(over), undefined);
      if (over === null || o === undefined || o.body.length === 0 || !canName(over)) continue;
      const held = new Set(tokenize(`${o.title ?? ""}\n${o.body}`));
      wrong.push({
        text: plainLine(o.title ?? o.body, 60),
        learned: o.learned_on.length > 0 ? o.learned_on : null,
        corrected: localDate(p.updated_at, zone),
        id: over,
        reached: [...asked].filter((t) => held.has(t)).length,
      });
    } else if (p.state === "settled" && p.how === "open") {
      if (canName(other)) standing.push(`disagrees with ${other}`);
    } else if (p.state === "unsettled" && p.a === c.id) {
      const b = store.row(p.b);
      if (b !== undefined && b.archived === 0 && b.superseded_by === null && canName(p.b)) standing.push(`unsettled — may be out of date, see ${p.b}`);
    }
  }
  // THE DATE A LATER UPDATE LEFT BEHIND (2026-12-26): updated twice, the memory that holds it is no longer one of the
  // pairs above, so it is read by the id the update kept.
  const dated = row.occurred_on !== null ? null : safe(() => dateLeftOnOf(store.row(c.id) ?? { meta: null }), null);
  if (dated !== null && canName(dated) && !earlier.some((e) => e.id === dated)) {
    const o = safe(() => store.row(dated), undefined);
    if (o !== undefined && o.body.length > 0 && o.occurred_on !== null) {
      earlier.push({ text: plainLine(o.title ?? o.body, 60), learned: o.learned_on.length > 0 ? o.learned_on : null, ...happenedThen(o), changed: null, id: dated });
    }
  }
  // "now" names the END of the chain, the memory recall's standing, a write's
  // neighbours and the dream's bundles name (`recall/standing.ts#labelHead`): on
  // A→B→C, A reads now C, not B. `labelHead` also decides whether it is earlier
  // at all, as it does there, and names a replacement since forgotten as faded.
  let folded = false;
  let nowFaded = false;
  let nowErased = false;
  if (changedOver) {
    const after = labelHead(store, c.id);
    if (after !== null) {
      nowErased = after.erased === true;
      now = nowErased ? "erased" : canName(after.id) ? after.id : "a later version";
      nowFaded = after.faded;
      folded = after.folded;
    }
  }
  // Matched earlier memories first, the best match first (2026-11-14: two
  // matched ones came out in whatever order the pairs were read); then by when
  // they changed, newest first. The sort is stable: a tie keeps the order read —
  // in-place versions newest first, then the pairs newest first
  // (`contradictionsOf`: `created_at DESC, rowid DESC`), as the footnote's
  // `(earlier: …)` does (`recall/standing.ts#standingOf`).
  const matchedAt = (e: EarlierVersion): number | undefined => (e.id === undefined ? undefined : c.foldedEarlier.get(e.id));
  earlier.sort((a, b) => {
    const sa = matchedAt(a);
    const sb = matchedAt(b);
    if (sa !== undefined || sb !== undefined) {
      if (sa === undefined) return 1;
      if (sb === undefined) return -1;
      if (sa !== sb) return sb - sa;
    }
    return (b.changed ?? "").localeCompare(a.changed ?? "");
  });
  // The one that holds the date is always among those shown (a merge's two parts would fill them).
  const datedAt = dated === null ? -1 : earlier.findIndex((e) => e.id === dated);
  if (datedAt >= FACTS_EARLIER_SHOWN) earlier.splice(FACTS_EARLIER_SHOWN - 1, 0, ...earlier.splice(datedAt, 1));
  // Corrected: those the question's words reach first (a search that names
  // one should find it here), then the latest corrected.
  wrong.sort((a, b) => b.reached - a.reached || (b.corrected ?? "").localeCompare(a.corrected ?? "") || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const correctedShown = wrong.slice(0, FACTS_CORRECTED_SHOWN).map(({ text, learned, corrected: on, id }) => ({ text, learned, corrected: on, id }));
  const title = shownTitle(row.title ?? doc.title);
  const block = blockOf(text);
  return {
    id: c.id,
    faded,
    title,
    line: title !== null && title.trim().length > 0 ? plainLine(title, 100) : plainLine(text, 80),
    kind: row.kind,
    journal,
    ...(chapter === undefined ? {} : { chapter }),
    body,
    ...(excerpt.focus === undefined ? {} : { focus: excerpt.focus }),
    ...(excerpt.mid === true ? { mid: true as const } : {}),
    ...(excerpt.match === undefined || excerpt.text.length === flat.length ? {} : { match: excerpt.match }),
    ...(excerpt.asked === undefined ? {} : { asked: unbroken(excerpt.asked) }),
    ...(flat.length > excerpt.text.length && flat.length <= mostShown(FACTS_WHOLE_CHARS) + FACTS_FILL_CHARS + REQUEST_CHARS ? { full: unbroken(flat) } : {}),
    ...(short === null ? {} : { short: cutOf(short) }),
    ...(middle.length === 0 ? {} : { middle: Object.fromEntries(middle) }),
    wordChars: flat.length,
    bodyChars: doc.body.length,
    whole: body.length === flat.length && chapter === undefined,
    ...(block === null ? {} : { block }),
    saidBy: row.said_by,
    // A recall row carries no meta for a memory: the stored row does.
    ...(journal ? {} : readerOf(store.row(row.id))),
    status: row.status,
    occurredOn: row.occurred_on,
    // A journal entry is no reminder.
    ...(due === null || journal ? {} : { due: due.date, ...(due.every === undefined ? {} : { every: due.every }), ...(due.overdue === true ? { overdue: true as const } : {}), ...(due.overdueDays === undefined ? {} : { overdueDays: due.overdueDays }), ...(due.next === undefined ? {} : { next: due.next }) }),
    learned,
    ...(lastWritten !== null && lastWritten !== learned ? { lastWritten } : {}),
    ...((): { updated?: string } => {
      const d = journal || now !== undefined ? null : safe(() => updatedDay(store, row.id), null);
      return d === null ? {} : { updated: d };
    })(),
    ...((): { saidAgain?: string } => {
      const d = journal ? null : saidAgainOn(store, row.id);
      return d === null || d === learned ? {} : { saidAgain: d };
    })(),
    ...(learnedAt.length === 5 ? { learnedAt } : {}),
    where: parts?.where ?? null,
    who: parts?.who ?? null,
    current: now === undefined,
    ...(now === undefined ? {} : { now, ...(nowErased ? { nowErased: true as const } : {}), ...(nowFaded ? { nowFaded: true as const } : {}), ...(folded ? { folded: true as const } : {}) }),
    earlier: earlier.slice(0, FACTS_EARLIER_SHOWN),
    earlierMore: earlier.slice(FACTS_EARLIER_SHOWN).filter((e) => e.folded !== true).length,
    ...(earlier.slice(FACTS_EARLIER_SHOWN).some((e) => e.folded === true) ? { partsMore: earlier.slice(FACTS_EARLIER_SHOWN).filter((e) => e.folded === true).length } : {}),
    corrected,
    ...(correctedShown.length === 0 ? {} : { correctedShown }),
    standing: standing.slice(0, 2),
    // A RULE OR FACT THAT HOLDS UNTIL SOMETHING (FL3): said on its fact line, so the reader can check it still holds.
    ...((): { holdsUntil?: string; holdsEnded?: string } => {
      const h = journal ? null : safe(() => holdsUntilOf(JSON.parse(store.row(row.id)?.meta ?? "{}") as Record<string, unknown>), null);
      if (h === null) return {};
      const ended = safe(() => holdsMayHaveEnded(store).get(row.id) ?? null, null);
      // A date in words is said as the day it named, read against the day it was written (F7):
      // the door read it the same way, so this is the date the reminder got.
      const on = learned === null ? null : safe(() => holdsUntilDate(h, learned, zone), null);
      const shown = on === null || h.replace(/^(?:until|till|through|by)\s+/iu, "").trim() === on ? {} : { holdsUntilOn: on };
      return { holdsUntil: h, ...shown, ...(ended === null ? {} : { holdsEnded: ended }) };
    })(),
    ways: (["words", "meaning", "subject", "session", "time"] as const).filter((x) => c.ways.has(x)),
    ...(c.timeBy === undefined ? {} : { timeBy: c.timeBy }),
    score: Math.round(c.score * 1000) / 1000,
  };
}

/** Where and when the anchor session was at work, and who else was here then. */
interface Stretch {
  readonly scope: string;
  readonly firstAt: number;
  readonly lastAt: number;
  readonly others: readonly { readonly firstAt: number; readonly lastAt: number }[];
}

const normScope = (s: string): string => s.trim().replace(/\/+$/, "");

/**
 * A note an unbound server wrote, read as the anchor session's when it can be
 * no one else's (`deliberate.ts#provenanceParts`' rule): written in this
 * directory, inside the session's stretch, and inside no other session's.
 */
function placedIn(r: RecallRow, s: Stretch): boolean {
  const at = r.created_at;
  if (at === null || r.origin_scope === null || normScope(r.origin_scope) !== normScope(s.scope)) return false;
  if (at < s.firstAt || at > s.lastAt) return false;
  return !s.others.some((o) => at >= o.firstAt && at <= o.lastAt);
}

/**
 * THE LAST SESSION a question means: in a directory, the session the wake's
 * "Last here" names, else the newest other session at work here; without one
 * (the console), the newest journal's session anywhere. Its window is the
 * days it was at work. Null when there is none.
 */
function lastSession(
  ctx: FactsContext,
  rows: ReadonlyMap<string, RecallRow>,
  zone: string,
): { session: string; from: string; to: string; stretch: Stretch | null } | null {
  const scope = ctx.scope?.trim() ?? "";
  if (scope.length > 0) {
    const spans = ctx.counterpart.spans;
    const here = spans === undefined ? [] : safe(() => sessionsHere(spans, scope), []);
    const stretchOf = (session: string, firstAt: number, lastAt: number): Stretch => ({
      scope,
      firstAt,
      lastAt,
      others: here.filter((h) => h.session !== session),
    });
    try {
      const named = ctx.counterpart.chaptersHereFor?.(scope, ctx.sessionId)[0];
      if (named !== undefined) {
        const session = named.chapter.session;
        const own = here.find((h) => h.session === session);
        return {
          session,
          from: localDate(named.firstAt, zone),
          to: localDate(named.lastAt, zone),
          stretch: stretchOf(session, own?.firstAt ?? named.firstAt, own?.lastAt ?? named.lastAt),
        };
      }
    } catch {
      /* fall through to the sessions here */
    }
    const s = here.filter((h) => h.session !== ctx.sessionId).sort((a, b) => b.lastAt - a.lastAt)[0];
    if (s !== undefined) {
      return { session: s.session, from: localDate(s.firstAt, zone), to: localDate(s.lastAt, zone), stretch: stretchOf(s.session, s.firstAt, s.lastAt) };
    }
  }
  let best: RecallRow | null = null;
  for (const r of rows.values()) {
    if (r.type !== "episode") continue;
    const s = sessionOf(r);
    if (s === null || s === ctx.sessionId) continue;
    if (best === null || (r.updated_at ?? 0) > (best.updated_at ?? 0)) best = r;
  }
  if (best === null) return null;
  const session = sessionOf(best) as string;
  const first = best.created_at ?? best.updated_at ?? 0;
  const last = best.updated_at ?? first;
  if (first <= 0) return null;
  return { session, from: localDate(first, zone), to: localDate(last, zone), stretch: null };
}

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

// ── the answer, as labeled lines ───────────────────────────────────────────

const SAID: Readonly<Record<string, string>> = { owner: "you said", self: "I said", inferred: "inferred" };

/** Why words alone answered, in plain words. */
function channelWords(semantic: SemanticSource): string | null {
  if (semantic === "in-line") return null;
  if (semantic === "embedder-off") return "by words only — recall by meaning is off";
  if (semantic === "embed-failed") return "by words only — the question could not be embedded";
  return null;
}

/**
 * " · may be inside the time asked" for an event date coarser than the window
 * (a month, a year, a range) that only partly overlaps it. Checked against the
 * window as asked (`said`), not the stretched one the filter uses: a
 * neighbouring month touches "last month" only through the stretch, and is
 * not inside it. Such a fact is
 * kept by the window, but read beside a day window ("04-30..05-30") a bare
 * "2023-04" looked outside it, and the reader left the snake plant out of
 * "plants I got in the last month" (bench 3a704032, 2026-10-18).
 *
 * Benchmark-motivated and held lightly (Mike, 2026-10-18): kept because the
 * label is true for a real user too. Revisit around 2026-10-25: drop it if
 * live use shows it as noise.
 */
function partlyInWindow(occurredOn: string | null, window: DayWindow | null): string {
  if (occurredOn === null || window === null) return "";
  const c = parseCalendarDate(occurredOn);
  if (c === null || c.precision === "day") return "";
  const overlaps = c.first <= window.to && c.last >= window.from;
  const contained = c.first >= window.from && c.last <= window.to;
  return overlaps && !contained ? " · may be inside the time asked" : "";
}

/** A reader host's own note, labelled for recall (CX2, `core/reader-note.ts`). */
function readerOf(row: { readonly meta?: unknown } | undefined): { reader?: string } {
  const line = readerNoteLine(row, (h) => (h === CODEX_HOST ? CODEX_HOST_NAME : h));
  return line === null ? {} : { reader: line };
}

/** The same words, but for spacing and a closing full stop. */
function sameWords(a: string, b: string): boolean {
  // One leading "the", the case of the first letter after it, and one closing
  // period say nothing the other doesn't. Case elsewhere can (a path, an id,
  // "US"), and so can "a" ("A positive"), so both are compared as written.
  const norm = (t: string): string => {
    const s = t.replace(/\s+/g, " ").trim().replace(/\.$/, "").replace(/^the /i, "");
    return s.charAt(0).toLowerCase() + s.slice(1);
  };
  return norm(a) === norm(b);
}

/** ", overdue", or for a repeat whose last occurrence is still owed ", 1 day overdue, next Fri 2027-12-31". */
function overdueWords(m: Pick<FactItem, "overdueDays" | "next">, today: string): string {
  if (m.overdueDays === undefined) return ", overdue";
  return `, ${String(m.overdueDays)} day${m.overdueDays === 1 ? "" : "s"} overdue${m.next === undefined ? "" : `, next ${dueDateWords(m.next, today)}`}`;
}

/**
 * One result's lines: the head line (`N. <title or words> · <id> · <ways>`),
 * who said it and when, earlier and corrected versions, then the words — left
 * out when the head line already said them whole (`sameWords`).
 */
function itemLines(m: FactItem, i: number | "-", today: string, excerptChars: number, fill: boolean, time: string | undefined, window: DayWindow | null): string[] {
  const out: string[] = [];
  const mark = m.journal ? "[journal] " : "";
  const ch = m.chapter === undefined ? "" : ` (chapter ${String(m.chapter.n)} of ${String(m.chapter.of)})`;
  // A match from before the window (TW1) is not one of the page's ranks: a dash, not a number.
  out.push(`${i === "-" ? "-" : `${String(i)}.`} ${mark}${m.line} · ${m.id}${ch}${m.ways.length === 0 ? "" : ` · ${m.ways.join(", ")}`}${m.faded ? " · faded: weak, below reach" : ""}`);
  if (m.journal) {
    out.push(`   my journal · written ${shortDate(m.learned, today)}${m.lastWritten === undefined || m.lastWritten === null ? "" : `..${shortDate(m.lastWritten, today)}`}${m.where === null ? "" : ` in ${m.where}`}${m.who === null ? "" : ` · ${m.who}`}`);
  } else {
    const happened =
      m.occurredOn === null
        ? null
        : `${happenedWord(m.status)} ${shortDateWithWeekday(m.occurredOn, today)}${partlyInWindow(m.occurredOn, window)}`;
    // THE REMINDER DATE (2026-11-13, the wren findings' P2): "no event date" on a
    // memory with one read as "no reminder date" and was written down as such.
    // Beside an event date only when it says something more (a different day).
    const dueSaid =
      m.due === undefined || (m.occurredOn !== null && m.due === m.occurredOn && m.overdue !== true)
        ? null
        : `due ${dueDateWords(m.due, today)}${m.every === undefined ? "" : `, ${m.every}`}${m.overdue === true ? overdueWords(m, today) : m.timeBy === "due" ? " (in the window by this date)" : ""}`;
    const occurred = [happened, dueSaid].filter((s): s is string => s !== null).join(" · ") || "no event date";
    out.push(`   ${saidWords(m.saidBy, m.status)} · ${occurred}`);
    if (m.reader !== undefined) out.push(`   ${m.reader}`);
    const where = m.where === null ? "" : ` in ${m.where}`;
    const who = m.who === null ? "" : ` · ${m.who}`;
    // Said only when it isn't the learned day (review of #958): the same day twice says nothing.
    const updated = m.updated === undefined || m.updated === m.learned ? "" : ` · updated ${shortDate(m.updated, today)}`;
    const standing = m.current ? "CURRENT" : m.nowErased === true ? "earlier — its replacement was erased" : m.nowFaded === true ? `earlier — its replacement ${m.now ?? "?"} has faded` : m.folded === true ? `folded into ${m.now ?? "?"}` : `earlier — now ${m.now ?? "?"}`;
    const extra = `${m.standing.length === 0 ? "" : ` · ${m.standing.join(" · ")}`}${m.holdsUntil === undefined ? "" : ` · ${holdsWords(m.holdsUntil)}${m.holdsUntilOn === undefined ? "" : ` (${shortDate(m.holdsUntilOn, today)})`}${m.holdsEnded === undefined ? "" : ` (the night read that it may have happened, ${shortDate(m.holdsEnded, today)})`}`}`;
    const by = m.timeBy === "learned" && m.occurredOn === null ? " (in the window by this date)" : "";
    const at = time === undefined ? "" : ` ${time}`;
    const again = m.saidAgain === undefined ? "" : `, said again ${shortDate(m.saidAgain, today)}${m.timeBy === "said-again" ? " (in the window by this date)" : ""}`;
    out.push(`   learned ${m.learned === null ? "date unknown" : `${shortDate(m.learned, today)}${at}`}${by}${again}${where}${who}${updated} · ${standing}${extra}`);
  }
  for (const e of m.earlier) {
    const dates = [...(e.happened === undefined ? [] : [`${e.happened.word} ${shortDateWithWeekday(e.happened.on, today)}`]), ...(e.learned === null ? [] : [`learned ${shortDate(e.learned, today)}`])];
    const learned = dates.length === 0 ? "" : ` (${dates.join(", ")})`;
    // A fold's part was gathered, not replaced: `part: …, folded in <date>`.
    const changed = e.changed === null ? "" : `, ${e.folded === true ? "folded in" : "changed"} ${shortDate(e.changed, today)}`;
    out.push(`   ${e.folded === true ? "part" : "earlier"}: "${e.text}"${learned}${changed}${e.id === undefined ? "" : ` · ${e.id}`}`);
  }
  if (m.earlierMore > 0) out.push(`   +${String(m.earlierMore)} more earlier`);
  if ((m.partsMore ?? 0) > 0) out.push(`   +${String(m.partsMore)} more ${m.partsMore === 1 ? "part" : "parts"}`);
  // Corrected versions were WRONG: said so in front, never read as a fact,
  // each with its id so it can be opened (a correction can itself be wrong).
  const named = m.correctedShown ?? [];
  for (const e of named) {
    const learned = e.learned === null ? "" : ` (learned ${shortDate(e.learned, today)})`;
    const on = e.corrected === null ? "" : `, corrected ${shortDate(e.corrected, today)}`;
    out.push(`   corrected (was wrong): "${e.text}"${learned}${on} · ${e.id}`);
  }
  const unnamed = m.corrected - named.length;
  if (unnamed > 0) {
    out.push(
      named.length === 0
        ? `   ${String(unnamed)} corrected version${unnamed === 1 ? "" : "s"} hidden`
        : `   +${String(unnamed)} more corrected (was wrong)`,
    );
  }
  // A short memory with no title, or a title that is its words, said its words
  // already on the head line: they are not said again (2026-11-27, adebench).
  // The head line stays — rank, id and ways ride on it. A title that is only
  // the start of the words keeps them.
  if (!m.journal && m.whole && m.block === undefined && sameWords(m.line, m.body)) return out;
  out.push(wordsLine(m, excerptChars, fill));
  return out;
}

/** A result's words as its last line says them, with what they leave out. */
function wordsLine(m: FactItem, excerptChars: number, fill: boolean): string {
  const { words, cut, mid, asked } = shownAt(m, excerptChars, fill);
  // The verbatim trial (2026-10-11): a list or a table kept word for word is
  // flattened into the excerpt; saying it is there tells a reader the rest is
  // worth the read by id.
  const block = m.block !== undefined && words !== m.full && (!m.whole || words !== m.body) ? ` (${m.block}; read whole by id)` : "";
  // What is left out, said in words (2026-12-22; the id is on the head line): "…" by
  // itself was passed over, and half a confidence passed on. At 0 no words
  // are shown at all, and the foot says how to read them.
  const left = cut > 0 && excerptChars > 0 ? ` ${leftOut(cut, mid)}` : "";
  // A list closed after a whole item still goes on: "…" says so in front of its label.
  const on = block.length > 0 && cut > 0 && !words.endsWith("…") ? "…" : "";
  return `   ${words}${on}${block}${left}${asked === undefined ? "" : ` ${asked}`}`;
}

/**
 * A result's words at one step of the answer's room, how many of its characters
 * they leave out, and whether they stop inside a sentence. At 700, 600, 500
 * and 300 the excerpt made for that room (LC1); below that, the 300 one cut again around
 * its match (QX1). By the step, never by the length: an excerpt
 * runs past its step to finish a sentence. `fill`: a memory with little left is
 * shown whole. `asked`: a request the words shown leave out.
 */
function shownAt(m: FactItem, excerptChars: number, fill: boolean): { readonly words: string; readonly cut: number; readonly mid: boolean; readonly asked?: string } {
  const from: ItemCut = (excerptChars <= RECALL_EXCERPT_CHARS ? m.short : m.middle?.[excerptChars]) ?? m;
  const at: FocusedExcerpt = excerptChars >= RECALL_EXCERPT_CHARS ? { text: from.body, ...(from.mid === true ? { mid: true } : {}) } : refocus(from.body, from.focus, excerptChars, from.mid === true, from.match);
  if (at.text.length === m.wordChars && at.mid !== true) return { words: at.text, cut: 0, mid: false };
  // Its own marks aren't the memory's words.
  const marks = (from.focus === undefined ? 0 : 3) + (at.text.endsWith("…") ? 1 : 0);
  // Below 300 the words are cut from the 300 ones: a request those held, or came with, is still said.
  const asked = excerptChars < 20 ? null : ((excerptChars < RECALL_EXCERPT_CHARS ? requestLeftOut(at.text, from.body, (at.focus ?? at.match)?.start) : null) ?? (from.asked === undefined || at.text.includes(from.asked) ? null : from.asked));
  const cut = Math.max(1, m.wordChars - at.text.length + marks - (asked === null ? 0 : asked.length));
  if (fill && excerptChars > 0 && m.full !== undefined && cut < FACTS_FILL_CHARS) return { words: m.full, cut: 0, mid: false };
  return { words: at.text, cut, mid: at.mid === true, ...(asked === null ? {} : { asked }) };
}

const NONE_WHOLE: ReadonlySet<FactItem> = new Set();

/**
 * THE ROOM A STEP LEAVES (2026-12-23; lightly held, revisit). Every excerpt
 * steps back together, so a page stops at the first step where all of them fit,
 * with room to spare. That room shows results whole, one at a time, the best
 * first: those `FACTS_WHOLE_CHARS` shows whole, or with little left
 * (`FACTS_FILL_CHARS`). So the lowest-ranked are the ones that stay short. One
 * too long for what is left is passed over.
 * Whole or not at all: a longer excerpt would show more of a memory with its
 * condition ("don't tell Sam", "only if he asks") still left out, and the word
 * list doesn't know every way to put one. Nothing else on the page changes, and
 * nothing it shows is shown less.
 */
function wholeInRoom(items: readonly FactItem[], excerptChars: number, fill: boolean, room: number): ReadonlySet<FactItem> {
  const out = new Set<FactItem>();
  // At 0 no words are shown at all: the page has no room to give.
  if (excerptChars === 0 || (excerptChars === FACTS_WHOLE_CHARS && fill)) return out;
  let left = room;
  for (const m of items) {
    if (m.edge === true || shownAt(m, FACTS_WHOLE_CHARS, true).cut > 0 || shownAt(m, excerptChars, fill).cut === 0) continue;
    const more = wordsLine(m, FACTS_WHOLE_CHARS, true).length - wordsLine(m, excerptChars, fill).length;
    if (more > left) continue;
    left -= more;
    out.add(m);
  }
  return out;
}

/** List items and table rows: a line led by a bullet or a number, or a line between pipes. */
const LIST_ITEM = /^[ \t]*(?:[-*+•]|\d{1,4}[.)])[ \t]+\S/;
const TABLE_ROW = /^[ \t]*\|.*\|[ \t]*$/;
const TABLE_RULE = /^[ \t]*\|[ \t:|-]+\|[ \t]*$/;
/** Fewer list items or table rows than these are a sentence's worth, not a block worth naming. */
const LIST_MIN_ITEMS = 5;
const TABLE_MIN_ROWS = 3;

/**
 * "a list, 100 items" or "a table, 12 rows" when the words hold one, else
 * null. Counted on the words before they are flattened into an excerpt; a
 * table's header row and its rule are not counted as rows.
 */
export function blockOf(text: string): string | null {
  let items = 0;
  let rows = 0;
  for (const line of text.split("\n")) {
    if (TABLE_ROW.test(line)) {
      if (!TABLE_RULE.test(line)) rows += 1;
    } else if (LIST_ITEM.test(line)) items += 1;
  }
  const data = Math.max(0, rows - 1);
  if (data >= TABLE_MIN_ROWS && data >= items) return `a table, ${String(data)} rows`;
  if (items >= LIST_MIN_ITEMS) return `a list, ${String(items)} items`;
  return null;
}

/**
 * ORDER WITHIN A DAY (2026-10-11): results that read as the same day — the
 * same event day (else learned day) AND the same learned day — would read as
 * a tie, so each of them shows the time it was learned (`learned 05-25
 * 09:52`). Only when they collide in one answer and their times differ: a
 * lone result, results on different days, results learned on different days
 * (their learned dates already order them) and rows with no `created_at`
 * keep their lines. An event date that is a range or a month has no day to
 * order within. The time is when it was LEARNED, and the line says so.
 */
function sameDayTimes(memories: readonly FactItem[]): ReadonlyMap<string, string> {
  const groups = new Map<string, FactItem[]>();
  for (const m of memories) {
    if (m.journal || m.learnedAt === undefined || m.learned === null) continue;
    let day = m.learned;
    if (m.occurredOn !== null) {
      const c = parseCalendarDate(m.occurredOn);
      if (c === null || c.precision !== "day") continue;
      day = c.first;
    }
    const key = `${day}|${m.learned}`;
    const g = groups.get(key);
    if (g === undefined) groups.set(key, [m]);
    else g.push(m);
  }
  const out = new Map<string, string>();
  for (const g of groups.values()) {
    if (g.length < 2 || new Set(g.map((m) => m.learnedAt)).size < 2) continue;
    for (const m of g) if (m.learnedAt !== undefined) out.set(m.id, m.learnedAt);
  }
  return out;
}

/**
 * The answer a facts question returns, as labeled lines. Bounded by
 * `RECALL_RESULT_CHARS`: past it, the excerpts step back from 700 to 300
 * first (LC1), then "also due", the matches from before the window and the
 * title tail go, then excerpts are cut shorter until it fits.
 */
export function renderFacts(r: FactsResult): string {
  return renderFactsShown(r).text;
}

/**
 * `renderFacts`, and whether the matches from before the window
 * (`fromBefore`) made it into the text: dropped for room, they were not shown,
 * so they are not in the answer's `ids` either (review of #904).
 */
export function renderFactsShown(r: FactsResult): {
  readonly text: string;
  /** `text` without the lines under its summaries (`facts-part.ts`): the page as it is chosen, and what ships when they don't fit the result. */
  readonly plain: string;
  readonly fromBeforeShown: boolean;
  /** The before-block's items the text shows (in the answer's `ids`). */
  readonly fromBeforeIds: readonly string[];
} {
  // The title tail goes before any excerpt is cut (2026-10-20, from the
  // benchmark loss read; helps real recall too; lightly held, revisit; first
  // after the excerpts reached 60, changed on the review of #544): the page's
  // own results outrank a sight of the next ones.
  // "Also due in this window" goes first of all (2026-11-13): it is not a
  // match, and never pushes one off the page.
  // The matches from before the window (TW1, 2026-12-02) go next, before the
  // tail: they are outside the time asked, and never cost a result its room.
  // Before any of them, the excerpts step back from `FACTS_WHOLE_CHARS` to
  // 300 (LC1, 2026-12-10): a block is a whole line of sight, 400 characters
  // more of a result is not. And before that step, what an open end added past
  // TW1's picks (`FactItem.edge`; HR2) goes: it never costs a result its 700.
  const steps: readonly (readonly [number, boolean, boolean, boolean, boolean])[] = [
    [FACTS_WHOLE_CHARS, true, true, true, true],
    [FACTS_WHOLE_CHARS, true, true, true, false],
    ...FACTS_MIDDLE_CHARS.map((n) => [n, true, true, true, false] as const),
    [RECALL_EXCERPT_CHARS, true, true, true, false],
    [RECALL_EXCERPT_CHARS, true, false, true, false],
    [RECALL_EXCERPT_CHARS, true, false, false, false],
    [RECALL_EXCERPT_CHARS, false, false, false, false],
    [150, false, false, false, false],
    [60, false, false, false, false],
    [0, false, false, false, false],
  ];
  const items = r.fromBefore?.items ?? [];
  const edges = items.some((m) => m.edge === true);
  for (const [excerpt, withTail, withAlso, withBefore, withEdge] of steps) {
    // Without anything the open end added, the second step is the first again.
    if (!withEdge && !edges && excerpt === FACTS_WHOLE_CHARS) continue;
    // Memories with little left shown whole, where that fits; it costs no step.
    const filled = renderAt(r, r.today, excerpt, true, withTail, withAlso, withBefore, withEdge);
    const fill = filled.length <= RECALL_RESULT_CHARS;
    const text = fill ? filled : renderAt(r, r.today, excerpt, false, withTail, withAlso, withBefore, withEdge);
    if (text.length <= RECALL_RESULT_CHARS || excerpt === 0) {
      const shown = withBefore ? items.filter((m) => withEdge || m.edge !== true) : [];
      const page = text.length <= RECALL_RESULT_CHARS ? text : cutExcerpt(text, RECALL_RESULT_CHARS);
      let whole = wholeInRoom([...r.memories, ...shown], excerpt, fill, RECALL_RESULT_CHARS - page.length);
      let plain = whole.size === 0 ? page : renderAt(r, r.today, excerpt, fill, withTail, withAlso, withBefore, withEdge, whole);
      if (plain.length > RECALL_RESULT_CHARS) [whole, plain] = [NONE_WHOLE, page];
      // The step is chosen; now the folded memories, under summaries shown with their words.
      const parts = excerpt === 0 ? new Map<string, string>() : partLines([...r.memories, ...shown], r.today, page.length);
      return {
        text: parts.size === 0 ? plain : renderAt(r, r.today, excerpt, fill, withTail, withAlso, withBefore, withEdge, whole, parts),
        plain,
        fromBeforeShown: shown.length > 0,
        fromBeforeIds: shown.map((m) => m.id),
      };
    }
  }
  return { text: "", plain: "", fromBeforeShown: false, fromBeforeIds: [] };
}

/**
 * The line under each summary that has one (`FactItem.part`), by the summary's
 * id, in page order: the first, then those that fit `FACTS_PARTS_SHARE` of a
 * `page` this long:
 *
 *      earlier part of this (you said · done · learned 10-26): "…"; later: "…" (you said · done · learned 10-29); +1 newer
 */
function partLines(items: readonly FactItem[], today: string, page: number): Map<string, string> {
  const out = new Map<string, string>();
  const most = Math.floor(page * FACTS_PARTS_SHARE);
  let used = 0;
  for (const m of items) {
    const p = m.part;
    if (p === undefined) continue;
    const said = (x: PartFacts): string => {
      const all = partSaid(x, today);
      return all === "" ? "" : ` (${all})`;
    };
    const later = p.later === undefined ? "" : `; later: "${p.later.words}"${partTail(p.later)}${said(p.later)}${p.later.more === 0 ? "" : `; +${p.later.more} newer`}`;
    const line = `   earlier part of this${said(p)}: ${p.title === undefined ? "" : `${p.title}: `}"${p.words}"${partTail(p)}${later}`;
    // One too long for what is left doesn't end it: a shorter one below may still
    // fit, and takes nothing from the better results, whose turn came first.
    if (used > 0 && used + line.length + 1 > most) continue;
    used += line.length + 1;
    out.set(m.id, line);
  }
  return out;
}

/** Who said it, whether it is done or only proposed, and when: a folded memory's facts as a result's own lines word them, but for what isn't known. */
function partSaid(p: PartFacts, today: string): string {
  return [
    ...(p.saidBy === null ? [] : [SAID[p.saidBy] ?? p.saidBy]),
    ...(p.status === null ? [] : [p.status]),
    ...(p.occurredOn === null || p.occurredOn.length === 0 ? [] : [`${happenedWord(p.status)} ${shortDateWithWeekday(p.occurredOn, today)}`]),
    ...(p.learned === null ? [] : [`learned ${shortDate(p.learned, today)}`]),
    ...(p.reader === undefined ? [] : [p.reader]),
  ].join(" · ");
}

/** "you said · done", as every result says it. */
function saidWords(saidBy: string | null, status: string | null): string {
  return `${saidBy === null ? "speaker unknown" : (SAID[saidBy] ?? saidBy)} · ${status ?? "status unknown"}`;
}

/** What an event date is called: a plan is `for` its day, anything else `happened` on it. */
function happenedWord(status: string | null): string {
  return status === "planned" || status === "proposed" || status === "asked" ? "for" : "happened";
}

/**
 * The title tail's lines (`FACTS_TAIL_SIZE`; 2026-10-20, from the benchmark
 * loss read; helps real recall too; lightly held, revisit). The wording is for
 * Mike's review:
 *
 *   next 20, titles only (open any by id):
 *   11. Caroline's guinea pig Oscar · mem_e452d021afb1 · 2023-08-23
 *   12. [journal] The 10-12 release · epi_… · 10-12 · faded
 */
function tailLines(r: FactsResult, today: string): string[] {
  if (r.tail.length === 0) return [];
  const first = (r.page - 1) * FACTS_PAGE_SIZE + r.memories.length;
  const out = [`next ${String(r.tail.length)}, titles only (open any by id):`];
  r.tail.forEach((t, i) => {
    const date = t.date === null ? "" : ` · ${t.due === true ? `due ${dueDateWords(t.date, today, false)}` : shortDate(t.date, today)}${t.overdue === true ? ", overdue" : ""}`;
    const earlier = t.now === undefined ? "" : t.nowErased === true ? `${EARLIER_ERASED}: ` : `${earlierMark(t.now, t.folded === true, t.nowFaded === true)}: `;
    out.push(`${String(first + i + 1)}. ${t.journal ? "[journal] " : ""}${earlier}${t.line} · ${t.id}${date}${t.faded ? " · faded" : ""}`);
  });
  return out;
}

/**
 * "Also due in this window" (2026-11-13): the reminders due in a window still
 * to come that the question's words did not reach, by date, a title each.
 *
 *   also due in this window (3), not matches (open any by id):
 *   - Biscuit's vet: Thu 15 Oct 2026, 14:30 · due Thu 10-15 · mem_…
 *   - Put the bins out · due Tue 10-13, every Tuesday · mem_…
 *   +2 more
 */
function alsoDueLines(r: FactsResult, today: string): string[] {
  const a = r.alsoDue;
  if (a === undefined || a.items.length === 0) return [];
  const total = a.items.length + a.more;
  const out = [`also due in this window (${String(total)}), not matches (open any by id):`];
  for (const i of a.items) {
    // A month reads as one ("due in October", review of #817); a day or a range as the lines above write it.
    const month = readableMonth(i.due, today);
    const when = month === null ? dueDateWords(i.due, today) : `in ${month}`;
    out.push(`- ${i.line} · due ${when}${i.every === undefined ? "" : `, ${i.every}`} · ${i.id}`);
  }
  if (a.more > 0) out.push(`+${String(a.more)} more`);
  return out;
}

/**
 * The window's best matches from before it (TW1, 2026-12-02), after the
 * results, each as a result is shown but led by a dash, not a rank:
 *
 *   outside the window, from before it (the best 2 of 5; not in the time asked):
 *   - Prefers rabbits to cats · mem_… · words
 *      you said · done · happened 2034-05-06
 *      …
 */
function beforeLines(r: FactsResult, today: string, excerpt: number, fill: boolean, withEdge = true, whole: ReadonlySet<FactItem> = NONE_WHOLE, parts?: ReadonlyMap<string, string>): string[] {
  const b = (r.fromBefore?.items ?? []).filter((m) => withEdge || m.edge !== true);
  if (b.length === 0) return [];
  const of = Math.max(b.length, r.fromBefore?.of ?? 0);
  const early = r.fromBefore?.early;
  const out = [
    early !== undefined
      ? `nothing is dated that early (the first dated is ${shortDate(early, today)}); the best ${String(b.length)} of ${String(of)} outside the window:`
      : r.fromBefore?.after === true
        ? `nothing from the time asked; from after it instead (the best ${String(b.length)} of ${String(of)}; not in the time asked):`
        : r.fromBefore?.undated === true
          ? `planned, with no date given (the newest ${String(b.length)} of ${String(of)}):`
        : r.fromBefore?.ahead === true
          ? `told before it, not dated in the time asked (the best ${String(b.length)} of ${String(of)}):`
        : `outside the window, from before it (the best ${String(b.length)} of ${String(of)}; not in the time asked):`,
  ];
  // What the open end added past TW1's picks is shown at 300 (HR2, after LC1).
  for (const m of b) {
    out.push(...itemLines(m, "-", today, whole.has(m) ? FACTS_WHOLE_CHARS : m.edge === true ? Math.min(excerpt, RECALL_EXCERPT_CHARS) : excerpt, fill || whole.has(m), undefined, null));
    const part = parts?.get(m.id);
    if (part !== undefined) out.push(part);
  }
  return out;
}

function renderAt(r: FactsResult, today: string, excerpt: number, fill: boolean, withTail = true, withAlso = true, withBefore = true, withEdge = true, whole: ReadonlySet<FactItem> = NONE_WHOLE, parts?: ReadonlyMap<string, string>): string {
  const lines: string[] = [];
  const first = (r.page - 1) * FACTS_PAGE_SIZE;
  const shown = r.memories.length;
  const after = Math.max(0, r.matched - first - shown);
  const head: string[] = [`${String(r.matched)} match`];
  if (r.page > 1) head.push(`page ${String(r.page)}`);
  if (shown > 0) head.push(r.page > 1 ? `showing ${String(first + 1)}–${String(first + shown)}` : `showing ${String(shown)}`);
  if (r.page < r.pages) head.push(`${after > 0 ? `${String(after)} more` : "more"} → page ${String(r.page + 1)}`);
  if (r.faded > 0) head.push(r.faded === r.matched ? (r.matched === 1 ? "faded" : "all faded") : `${String(r.faded)} of them faded`);
  lines.push(head.join(" · "));
  if (r.time !== null) {
    const t = r.time;
    // An open end ("before 7/22", "after 7/22") reads as a cutoff, not as year 1 or 9999.
    const span = (w: DayWindow | null): string =>
      w === null
        ? ""
        : w.from === OPEN_START
          ? `through ${shortDate(w.to, today)}`
          : w.to === OPEN_END
            ? `${shortDate(w.from, today)} onward`
            : w.from === w.to
              ? shortDate(w.from, today)
              : `${shortDate(w.from, today)}..${shortDate(w.to, today)}`;
    // More than the blocks below ever show: how to see them.
    const out = t.outside > 0 ? ` · ${String(t.outside)} more match outside it${t.outside > FACTS_FROM_BEFORE_OPEN_SIZE ? "; ask again without the time to see them" : ""}` : "";
    if (t.thin !== undefined) {
      // A window that left almost nothing (`FACTS_THIN_INSIDE`): read, said, and not used as a filter.
      const clockSpan = t.thin.clock === undefined ? "" : `, ${t.thin.clock.from.slice(11)}–${t.thin.clock.to.slice(11)}`;
      const where =
        t.anchor !== undefined && t.anchor.kind === "event" && t.anchor.date !== null
          ? `${t.anchor.phrase} → ${shortDate(t.anchor.date, today)}${t.anchor.id === undefined ? "" : ` (${t.anchor.id})`}, window ${span(t.said)}`
          : `${t.cue} → ${span(t.said)}${clockSpan}`;
      const inside = t.thin.inside === 0 ? "nothing matched inside it" : `only ${String(t.thin.inside)} match${t.thin.inside === 1 ? "" : "es"} inside it`;
      lines.push(`time: ${where} — ${inside} and ${String(t.thin.outside)} outside, so nothing was filtered by date${t.thin.inside > 0 ? "; inside it first" : ""}`);
    } else if (t.anchor !== undefined && t.anchor.date === null) {
      lines.push(
        t.anchor.kind === "event"
          ? `time: ${t.cue} — no memory names "${t.anchor.phrase}", so nothing was filtered by time`
          : `time: ${t.cue} — no earlier session found, so nothing was filtered by time`,
      );
    } else if (t.anchor !== undefined) {
      const what = t.anchor.kind === "event" ? `${t.anchor.phrase} → ${shortDate(t.anchor.date, today)}${t.anchor.id === undefined ? "" : ` (${t.anchor.id})`}` : `${t.cue} → ${shortDate(t.anchor.date, today)}${t.anchor.session === undefined ? "" : ` (session ${t.anchor.session.slice(0, 8)}, its rows first)`}${t.window === null ? ", nothing filtered by date" : ""}`;
      const stretch = t.anchor.kind === "event" ? `, window ${span(t.window)}` : "";
      lines.push(`time: ${what}${stretch}${out}`);
    } else if (t.soft === true) {
      // A soft word (2026-10-20, from the benchmark loss read; helps real recall too; lightly held, revisit): read as a preference, said so.
      lines.push(`time: ${t.cue} → ${span(t.said)} first, nothing filtered by date`);
    } else {
      const stretch = t.stretch > 0 ? `, stretched ${String(t.stretch)} day${t.stretch === 1 ? "" : "s"} each side` : "";
      lines.push(`time: ${t.cue} → ${span(t.said)}${stretch}${out}`);
    }
    if (t.olderOpen !== undefined) {
      const { of, ids } = t.olderOpen;
      lines.push(`older: ${String(of)} reminder${of === 1 ? "" : "s"} more than a week late ${of === 1 ? "is" : "are"} still open; to read ${of === 1 ? "it" : of > ids.length ? `the newest ${String(ids.length)}` : "them"}, recall with ids: ${ids.join(", ")}`);
    }
  }
  if (r.subjects.length > 0) lines.push(`about: ${r.subjects.map((s) => s.name).join(", ")}`);
  const channel = channelWords(r.semantic);
  if (channel !== null) lines.push(channel);
  const notAll: string[] = [];
  if (r.meaningCapped) notAll.push(`meaning search hit its cap (${String(FACTS_MEANING_CAP)})`);
  if (r.weak > 0) notAll.push(`${String(r.weak)} weak match${r.weak === 1 ? "" : "es"} not shown`);
  if (notAll.length > 0) lines.push(`may not be everything: ${notAll.join(" · ")}`);
  if (r.duplicates > 0) {
    lines.push(`${String(r.duplicates)} near-duplicate${r.duplicates === 1 ? "" : "s"} of a result shown left out`);
  }
  // "Before my trip on the 14th" took the trip for its day: said, in the question's own words.
  const event = r.time?.beforeEvent;
  const aboutEvent = event === undefined ? [] : ["", `This lists what is due before ${shortDateWithWeekday(addDays(r.time?.said?.to ?? today, 1), today)}. For "${event}" itself, ask about it by name.`];
  const also = withAlso ? alsoDueLines(r, today) : [];
  const earlier = withBefore ? beforeLines(r, today, excerpt, fill, withEdge, whole, parts) : [];
  if (r.matched === 0 && earlier.length === 0) {
    lines.push("");
    lines.push(also.length > 0 ? "Nothing in the time asked matched the words, but something is due then." : r.time?.dueBy === true ? "Nothing with a date is due or planned by then, and nothing from the last week is overdue." : "Nothing matched. Try the words the memory itself would use, a person or project it names, or a wider time.");
    if (also.length > 0) lines.push("", ...also);
    return [...lines, ...aboutEvent].join("\n");
  }
  // Nothing inside the time asked, but the best matches before it follow (TW1).
  if (r.matched === 0) lines.push("", "Nothing matched inside the time asked.");
  const shownBefore = earlier.length > 0 ? (r.fromBefore?.items ?? []).filter((m) => withEdge || m.edge !== true) : [];
  const times = sameDayTimes(r.memories);
  // A soft word's past week is not a window the facts were kept by: no "may be inside the time asked".
  const asked = r.time?.soft === true || r.time?.thin !== undefined ? null : (r.time?.said ?? r.time?.window ?? null);
  // A window that left almost nothing (`FACTS_THIN_INSIDE`): a line where its
  // own matches end, so an answer never takes what lies outside for inside.
  const thin = r.time?.thin;
  const insideIds = new Set(thin?.ids ?? []);
  let marked = false;
  r.memories.forEach((m, i) => {
    if (thin !== undefined && !marked && !insideIds.has(m.id)) {
      marked = true;
      lines.push("", `${insideIds.size === 0 ? "nothing" : "nothing more"} inside the time asked; outside it, ranked by match:`);
    }
    lines.push("");
    lines.push(...itemLines(m, first + i + 1, today, whole.has(m) ? FACTS_WHOLE_CHARS : excerpt, fill || whole.has(m), times.get(m.id), asked));
    const part = parts?.get(m.id);
    if (part !== undefined) lines.push(part);
  });
  if (earlier.length > 0) lines.push("", ...earlier);
  const tail = withTail ? tailLines(r, today) : [];
  if (tail.length > 0) {
    lines.push("");
    lines.push(...tail);
  }
  if (also.length > 0) lines.push("", ...also);
  lines.push("");
  const foot: string[] = [];
  // A memory whole at 700 but stepped back for room is cut, and says so (LC1).
  const cut = (m: FactItem): boolean => m.chapter !== undefined || (!whole.has(m) && shownAt(m, excerpt, fill).cut > 0);
  const cutBefore = (m: FactItem): boolean => m.chapter !== undefined || (!whole.has(m) && shownAt(m, m.edge === true ? Math.min(excerpt, RECALL_EXCERPT_CHARS) : excerpt, fill).cut > 0);
  if (r.memories.some(cut) || tail.length > 0 || shownBefore.some(cutBefore)) foot.push(`read any whole with ids: [...] (up to ${String(RECALL_MAX_IDS)})`);
  if (r.page < r.pages) foot.push(`page: ${String(r.page + 1)} for the next`);
  if (foot.length > 0) lines.push(`${foot.join(" · ")}.`);
  if (r.memories.some((m) => m.journal) || (tail.length > 0 && r.tail.some((t) => t.journal)) || shownBefore.some((m) => m.journal)) lines.push(FACTS_JOURNAL_GLOSS);
  return [lines.join("\n").trimEnd(), ...aboutEvent].join("\n");
}

/** "holds until <phrase>", or "holds <phrase>" when the phrase already says until, till, through or by (FL3). */
export function holdsWords(phrase: string): string {
  return /^(?:until|till|through|by)\b/iu.test(phrase.trim()) ? `holds ${phrase.trim()}` : `holds until ${phrase.trim()}`;
}
