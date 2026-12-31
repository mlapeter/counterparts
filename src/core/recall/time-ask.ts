/**
 * THE TIME A FACTS QUESTION NAMES (2026-10-03, Release B of deliberate recall)
 * — a sibling of `recency-ask.ts`, read by `mcp/facts.ts` only.
 *
 * Facts mode treats time in a question as a FILTER: only memories inside the
 * window come back, with a count of the matches outside it. This file reads
 * the window off the question, says how far it stretches, and hands back the
 * question with the time words taken out — the rest is what the words and the
 * meaning search, or "last week" would match every memory that says "week".
 *
 * What it reads (a working default, held lightly; the revisit may widen it):
 *
 *   - **days**: "today", "yesterday", "this morning", a clock time
 *     (`recency-ask.ts`'s reading, reused; a bare clock, "after 9 PM", is
 *     today's and marked `bareClock`, which the caller widens when today
 *     holds nothing then: P1, 2026-12-10), "N days ago" (and "3-4 days ago",
 *     "3 or 4 days ago": both ends; review of #345), "a few days ago",
 *     "the other day", "past N days", "recently" / "lately" / "these days" /
 *     "nowadays" (the past week, SOFT since 2026-10-20, from the benchmark loss read;
 *     helps real recall too; lightly held, revisit: `SOFT_WORDS`), "last Saturday" (and "this
 *     past Saturday": the most recent Saturday BEFORE today, so asked on a
 *     Saturday it is a week ago; 2026-10-09). "This Saturday" and "on
 *     Saturday" are not read: either can be the coming one;
 *   - **weeks**: "last week" (Monday to Sunday), "this week" (Monday to
 *     today: a past question, kept so on the review of #815), "N weeks ago"
 *     (and "2-3 weeks ago": both weeks), "the past week";
 *   - **months**: "last month", "this month" (the 1st to today, as "this
 *     week"), "in September", "early / mid / late October", "the end of
 *     August";
 *   - **years** (2026-12-31, lightly held): "last year" (the calendar year
 *     before this one), "this year" (the whole year; asked about the past,
 *     January 1 to today, as "this month" is: `yearAsked`), "next year", "in
 *     2026" / "during 2026" / "back in 2025" / "the year 2026" / "from
 *     2026 on", a year that is the whole question ("2026"),
 *     "earlier this year", "later this year", and rolling from today "the
 *     past year", "in the last year", "the past two years", "the next year".
 *     EXACT, no stretch: New Year's Day is not last year. A bound word bounds
 *     one ("since last year", "before 2026"). A four-digit number is a year
 *     only after one of those words (`yearAsk` lists what is refused: a
 *     price, an amount, an id, "the 2026 budget", "last year's taxes"). And a month named from
 *     today (`relativeMonth`): "last December" is the most recent December
 *     before the month we are in (asked in January 2027, December 2026; asked
 *     in December 2026, December 2025), "this March", "next March", "October
 *     last year"; stretched as a month is. Read after every narrower time, so
 *     "yesterday" or "December 2026" in the same question is the time. A
 *     year written out is marked `guessed` (the caller lifts it when nearly
 *     empty); none of these is read from a statement before the question
 *     (`inLeadIn`), nor a year beside a soft word ("lately this year");
 *   - **ahead** (2026-11-13, the look-ahead fix, lightly held): "tomorrow"
 *     ("tomorrow morning" is the whole day; and "the day after tomorrow"),
 *     "this weekend" (this week's Saturday and
 *     Sunday), "next week" (next Monday to Sunday), "next month" (the calendar
 *     month), "the coming week" / "this coming week" / "the week ahead" / "the
 *     next week" (today and the seven days after it), "the next N days" /
 *     "the coming N days" (today and the N after it), "the next month" / "the
 *     coming month" (today to the same day next month). The mirrors of the
 *     backward words, except that a window still to come does NOT stretch:
 *     nothing is learned in the future, so a stretch back would only pull in
 *     what was learned the last two days, and a plan has its day. "Upcoming",
 *     "next Saturday" and "this Saturday" are not read (the `coming up` handle
 *     answers the first; the others can be either Saturday). The caller reads
 *     a window that reaches past today (or is today) against reminder dates (`mcp/
 *     facts.ts`);
 *   - **ranges** (2026-11-13): "between 12 and 18 October", "between 12
 *     October and 18 October", "from 12 to 18 October", "12 October to 18
 *     October", "October 12 through 18", "12-18 October", "Oct 12-18", "the
 *     12th to the 18th of October", "between 2026-10-12 and 2026-10-18",
 *     "10/12 to 10/18": one window from the first day through the second,
 *     exact, the whole phrase out of the question. Each end is a date in a
 *     shape below, or a bare day that takes the other end's month ("12" in
 *     "between 12 and 18 October"). "between" asks for "and"; the others for
 *     "to", "through", "thru", "till", "until" or a dash, "from" in front
 *     optional. A year written on one end only is the other's too, moved a
 *     year so the range runs forward ("between 28 December and 3 January
 *     2027" starts in 2026); written on both, each keeps its own (a range
 *     that then runs backward is none); with none, the first end's year is
 *     `yearFor`'s, as a date alone, and the second end is the next time its
 *     month and day come round on or after the first (so a range across the
 *     new year ends in January). A range that has to roll into the next year
 *     to run forward is one only when it spans at most `RANGE_ROLL_DAYS` (a
 *     year-end crossing; "between 3/4 and 1/2" is no range); within one
 *     month a second day before the first is none ("October 20 - 3 things").
 *     A BARE second day ("Oct 12-18", "Oct 5 to 7") ends a range only when
 *     the text ends after it, or punctuation or a year follows it ("Oct 12-18
 *     2025", "Oct 12 - 18, 2025": that year is both ends'); a word or a number
 *     after it makes it an amount ("Nov 1 - 5 tasks left", "Oct 5 - 12
 *     attendees", "Oct 5 - 7:30"). An end with a day number right after it
 *     is none either: "sets of 8 - 12 Oct 3" is October 3. An `M/D` that is
 *     an amount is no end; "between 3 and 5 may" asks a capital May; two
 *     bare days alone are no range. A word that bounds a date in front of a
 *     range bounds the range (review of #815): "until" / "till" / "by" / "up
 *     to" / "as of" through its last day, "before" every day before its first, "after"
 *     every day after its last, "since" from its first day to today ("by
 *     10/12-10/18" is through 10-18), exact. "Between" takes a comma before
 *     its "and" ("between Dec 01, 2025, and Mar 15, 2026"; S2, 2026-12-03),
 *     and "to" a comma after a first end's year ("from Nov 3, 2026, to Nov 9,
 *     2026"; HR2).
 *     MONTHS AND YEARS as ends (S2): "between August 2025 and February 2026",
 *     "between March and May", "from March through May", "between Dec 1 and
 *     March", "between 2024 and 2025" run from the first day of the first
 *     end to the last day of the second, exact (`coarseRange`), and only
 *     inside "between … and" or "from … to": years as above, the first end's
 *     `yearFor`'s when neither is written ("between March and May" asked in
 *     February is last year's), no `RANGE_ROLL_DAYS` cap ("between November
 *     and February" crosses the new year), and such a crossing asked about
 *     the past (`RANGE_PAST`) once its start month has come is the one just
 *     gone (asked 12-03, 2025-11 to 2026-02). A possessive after the second end, a year
 *     past this one + 5, or a counting noun in front ("rent between 1900 and
 *     2000") is no range (review of #934);
 *   - **dates**: `2026-09-21`, `2026-09`, `09-21`, `9/21` (month first),
 *     `9/21/2026`, "Sep 21", "September 21st", "21 September", "September 21,
 *     2026" — a year written with the date is the year meant; without one,
 *     `yearFor` picks it. A word in front of a date bounds it (2026-10-09):
 *     "since" runs from the date to today (a month too); "before" / "prior to"
 *     is every day before it, "after" every day after it, open-ended; "until",
 *     "till", "up to", "up until", "by", "as of" and "as at" every day through
 *     it ("as of" is the state then, so what was said before the day counts:
 *     TW1, 2026-12-02, the OM-5 read; it had been that day alone) — but a date
 *     that names a thing on it ("before the 7/22 flight", "after July 22's
 *     standup") keeps its own day under "before" and "after" (review of #338).
 *     An open end is `OPEN_START` / `OPEN_END`, and a bounded window never
 *     stretches. A month and day with no year under "since" or "after" that
 *     has not come yet this year is last year's ("since 10/25" asked on
 *     10-03); under "before", "until" or "by" it is the year whose date is
 *     nearest today, last, this or next ("by 12/20" asked on 10-09 is this
 *     year's; "by 1/5" asked on 12-28 is next year's; "until Dec 30" asked on
 *     Jan 3 is still last year's; 2026-10-10); under "as of" or "as at", the
 *     most recent one that has come ("as of 12/20" asked on 10-03 is last
 *     year's: the state on a day that has come; review of #904). An amount
 *     is not a date: "7-8
 *     hours", "3/4 cup", "$5-10", and a
 *     fraction after a word of quantity ("cut it by 1/2"; "finish by 1/2" is
 *     still January 2) (2026-10-09); a leading zero ("09-28 minutes") keeps
 *     it a date (review of #345);
 *   - **P1 (2026-12-10; `NOTES.md`, "P1")**: a part of a month as a range
 *     end ("between March and early May"), an `M-D` end ("between 12-02 and
 *     12-08"), "through" as a bound word ("through March 2027"; not after
 *     "walk me through", `THROUGH_VERB`), a month under any bound word
 *     ("until early May", "after June"; not a bare name a verb follows,
 *     `MONTH_ENDS`), a list of dates as one window first to last (`listOf`),
 *     and a time in a how-long ask read soft (`INTERVAL_ASK`);
 *   - **a bound word before a day's name** (2026-12-26): "since", "before", "until",
 *     "by", "after" and "as of" bound "today", "yesterday", "last week", "last
 *     month" and "last Friday" as they bound a date, and "since I started again
 *     three weeks ago" runs from those days to today. A day still to come keeps
 *     its own reading ("by tomorrow" is tomorrow), as do "after today", "the
 *     day before yesterday" and "the week before last week";
 *   - **anchors**: an event ("around the cut-over", "during the release") or
 *     the last session ("where did we leave off", "last session"); a phrase
 *     with no topic is none ("during our chats", "the recent period": P1,
 *     `noTopic`), and one whose phrase states a date is that date ("during the
 *     review on 11-08" is 11-08, its words still searched: HR2). This file only names them; the caller resolves them against the store, because a
 *     date for "the cut-over" is a search, and "the last session" is a fact
 *     about this directory's sessions.
 *
 * STRETCH. A fuzzy window (a week, a month, part of a month) widens two days
 * each side, a near one ("3 days ago") one day; a named day or date stays
 * exact, and so does a window still to come ("next week"; see **ahead**).
 * `said` is the window as asked, `window` the one that filters.
 *
 * Deliberate only, and facts only. NO MODEL CALL: fixed lists and the store's
 * clock. Pure: `now` and `zone` come in.
 */
import { addDays, daysBetween, isDay, localDate, parseCalendarDate } from "../time.js";
import { readRecencyAsk } from "./recency-ask.js";

/** Days a fuzzy window (a week, a month, part of a month) widens on each side. */
export const FUZZY_STRETCH_DAYS = 2;
/** Days a near window ("3 days ago", "the other day") widens on each side. */
export const NEAR_STRETCH_DAYS = 1;

/** The first day of a window with no start ("before 7/22"): earlier than any date a row holds. */
export const OPEN_START = "0001-01-01";
/** The last day of a window with no end ("after 7/22"): later than any date a row holds. */
export const OPEN_END = "9999-12-31";

/** A stretch of calendar days, `YYYY-MM-DD`, inclusive. */
export interface DayWindow {
  readonly from: string;
  readonly to: string;
}

export type TimeAnchor =
  /** An event the question names: the caller searches the phrase and takes its date. */
  | { readonly kind: "event"; readonly phrase: string }
  /** The most recent session (here, when the caller knows where "here" is). */
  | { readonly kind: "session" };

export interface TimeAsk {
  /** The words that asked, as found in the question. */
  readonly cue: string;
  /** The window as asked, before the stretch. Null for an anchor (the caller resolves it). */
  readonly said: DayWindow | null;
  /** The window that filters: `said` widened by `stretch` days each side. */
  readonly window: DayWindow | null;
  /** Days each side; 0 is exact. An anchor's stretch applies once it is resolved. */
  readonly stretch: number;
  /** A time of day, as `YYYY-MM-DD HH:MM` bounds, when the question named one. */
  readonly clock: { readonly from: string; readonly to: string } | null;
  readonly anchor: TimeAnchor | null;
  /** The question with the time words taken out. */
  readonly rest: string;
  /**
   * A soft word ("lately", `SOFT_WORDS`), or a time that is a landmark in a
   * question about the time between two things ("how long after … by early
   * June", `INTERVAL_ASK`; P1, 2026-12-10): the window is a preference, not a
   * filter, unless the question is only time. Absent otherwise.
   */
  readonly soft?: true;
  /**
   * A clock time with no day named ("after 9 PM"): read as today, and the
   * caller widens to every day when today holds nothing then (P1, 2026-12-10).
   */
  readonly bareClock?: true;
  /**
   * A window read off a year written out ("in 1987", "2026"): a guess, since a
   * year in a question is often part of what is asked ("born in 1987", "what
   * did Orwell say in 1984"). The caller lifts it when it holds almost nothing
   * (`mcp/facts.ts`, `FACTS_THIN_INSIDE`), as it lifts an event anchor's.
   * "Last year", "this year" and a bounded year are the person's own fence.
   */
  readonly guessed?: true;
}

/**
 * The soft time words (2026-10-20, from the benchmark loss read; helps real
 * recall too; lightly held, revisit): how a person says "not long ago" without
 * meaning a cutoff. A bench question asked "what digestive issue did Sam
 * experience lately?" and the past-week filter hid the October answer three
 * months back (loc-conv-49-122). "these days" and "nowadays" are new (they
 * filtered nothing before); "of late" is left out, as in "because of late
 * fees". "most recent" is not here: it names a session ("most recent
 * session") or orders a kind ("my most recent trip"), not a stretch of days.
 */
export const SOFT_WORDS = /\b(?:recently|lately|these days|nowadays)\b/i;
const SOFT_WORDS_ALL = new RegExp(SOFT_WORDS.source, "gi");

/**
 * A question about what has happened, for a month range across the year end
 * (`coarseRange`, review of #934): past verbs only. Narrower than
 * `mcp/facts.ts#PAST_ASK`: no "was", "were", "had", "done" or "got", which
 * plans carry too ("what needs to be done", "what have I got on", "what was
 * planned for"). A closed list.
 */
const RANGE_PAST = new RegExp(
  "\\b(?:" +
    [
      "did", "didn['’]t", "happened", "went", "said", "decided", "finished", "worked", "talked", "learned", "learnt",
      "wrote", "spent", "ate", "met", "saw", "fixed", "changed", "discussed", "mentioned", "told", "sent", "bought",
    ].join("|") +
    ")\\b",
  "i",
);

const MONTH_NAMES = [
  ["january", "jan"],
  ["february", "feb"],
  ["march", "mar"],
  ["april", "apr"],
  ["may"],
  ["june", "jun"],
  ["july", "jul"],
  ["august", "aug"],
  ["september", "sept", "sep"],
  ["october", "oct"],
  ["november", "nov"],
  ["december", "dec"],
] as const;

const MONTH_ALT = MONTH_NAMES.flat().sort((a, b) => b.length - a.length).join("|");

/** A part of a month, as "early / mid / late October" name it. */
type MonthPart = "early" | "mid" | "late";
/** The words that name a part of a month in front of it. */
const PART_ALT = "early|mid|late|the start of|the beginning of|the end of|the middle of";

function partOf(word: string): MonthPart {
  const w = word.toLowerCase().replace(/\s+/g, " ");
  return w === "early" || w === "the start of" || w === "the beginning of" ? "early" : w === "mid" || w === "the middle of" ? "mid" : "late";
}

/** The days of a month's part: the 1st-10th, 11th-20th, 21st-last; the whole month with no part. */
function partDays(year: number, month: number, part: MonthPart | undefined): DayWindow {
  const ym = `${String(year).padStart(4, "0")}-${pad(month)}`;
  const last = lastDayOf(year, month);
  return part === "early" ? { from: `${ym}-01`, to: `${ym}-10` } : part === "mid" ? { from: `${ym}-11`, to: `${ym}-20` } : part === "late" ? { from: `${ym}-21`, to: last } : { from: `${ym}-01`, to: last };
}

/** Sunday first, as `daysBetween("1970-01-04", day) % 7` counts (that day was a Sunday). */
const WEEKDAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;

/** The words that bound a date in front of it, longest first ("up until" before "until"). */
const BOUND_ALT = "prior to|up until|up to|as of|as at|through|thru|before|after|since|until|till|by";
type Bound = "before" | "after" | "since" | "through";

/**
 * "Through" bounds what follows (P1, 2026-12-10: "through March 2027" is every
 * day up to and including March 2027, as "until" is) unless a verb of going
 * over something comes before it: "walk me through September", "go through
 * 9/21" ask about that time, not up to it. A closed list.
 */
const THROUGH_VERB = new RegExp(
  "\\b(?:" +
    [
      "walk", "walks", "walked", "walking", "talk", "talks", "talked", "talking", "take", "takes", "took", "taking",
      "run", "runs", "ran", "running", "go", "goes", "went", "going", "gone", "look", "looks", "looked", "looking",
      "read", "reads", "reading", "step", "steps", "stepped", "stepping", "get", "gets", "got", "getting", "sort",
      "sorted", "sorting", "think", "thought", "thinking", "work", "worked", "working", "sit", "sat", "scroll",
      "scrolled", "skim", "skimmed", "dig", "dug", "comb", "combed", "search", "searched", "guide", "guided", "lead",
      "led", "see", "saw", "flip", "flipped", "browse", "browsed", "power", "powered", "push", "pushed", "carry", "carried",
      "pull", "pulled", "pulling", "make", "made", "making", "struggle", "struggled", "slog", "slogged", "muddle", "muddled",
    ].join("|") +
    ")(?:\\s+(?:me|us|you|them|him|her|it))?(?:\\s+all(?:\\s+the\\s+way)?)?\\s+$" +
    // "Halfway through September", "all through September": a stretch of it, not up to it.
    "|\\b(?:halfway|midway|partway|part\\s+way|half\\s+way|all|right|straight)\\s+$",
  "i",
);

/**
 * What may follow a bare month under a bound word for it to be a time (review
 * of #985): the text's end, punctuation, or a word that goes on with the
 * question ("after April I moved", "by June what"). Anything else, a verb most
 * of all ("after April left"), makes the month a name. A closed list.
 */
const MONTH_ENDS = new RegExp(
  "^(?:\\s*$|\\s*[^\\w\\s]|\\s+(?:" +
    [
      "at", "with", "in", "on", "for", "to", "from", "of", "about", "near", "by", "around", "over", "across", "before", "after",
      "and", "or", "but", "so", "then", "when", "while", "during", "because", "if", "whether", "as", "until", "till", "since",
      "we", "i", "you", "they", "he", "she", "it", "the", "a", "an", "my", "our", "your", "their", "this", "that", "these",
      "what", "who", "where", "how", "which", "why", "last", "this", "next", "ago",
    ].join("|") +
    ")\\b)",
  "i",
);

/**
 * A past participle right before "by": what follows names who did it, not
 * when (fix round of #985): "what was said by April", "what was decided by
 * June and Anna", "the note written by May". A word ending in -ed or -en, or
 * one of the irregular ones. A closed list.
 */
const PASSIVE_BEFORE = new RegExp(
  "\\b(?:[a-z]+(?:ed|en)|" +
    [
      "said", "sent", "made", "told", "done", "paid", "bought", "brought", "built", "kept", "left", "held", "taught",
      "caught", "read", "set", "put", "sold", "found", "thought", "won", "lost", "led", "met", "meant", "heard", "shown",
      "run", "begun", "sung", "drawn", "grown", "known", "thrown", "flown", "seen", "felt", "spent", "lent", "shot",
    ].join("|") +
    ")\\s+$",
  "i",
);

/**
 * A question about the past, for a yearless month under "by", "until" or
 * "through" (fix round of #985): `RANGE_PAST`'s verbs, and "was", "were",
 * "had" as well; "what was the plan by the end of March?" asked in December is
 * this year's March. Wider than `RANGE_PAST` on purpose, which a plan's "was
 * planned for" must not move.
 */
const pastAsk = (text: string): boolean => RANGE_PAST.test(text) || /\b(?:was|were|had|wasn['’]t|weren['’]t|hadn['’]t)\b/i.test(text);

/**
 * A question that looks forward (OM27-A, 2026-12-15, the weak-writer review's
 * P4(i)): "the conference starting January 20", "what's planned for 1/8",
 * "my upcoming trip on March 3". A closed list of forward words, and never a
 * past one (`pastAsk`): "what did I plan for January 20" stays the one that
 * has come.
 */
const FORWARD_ASK =
  /\b(?:upcoming|coming|next|starting|starts|begins|scheduled|planned|planning|plans?|due|will|won['’]t|going to|gonna|ahead|expected|expecting|soon)\b|\b\w+['’]ll\b/i;
/** A perfect tense ("I've been on it since", "has started") looks back, whatever forward word follows. */
const PERFECT_ASK = /\bbeen\b|(?:\bhas|\bhave|['’]ve)\s+(?!planned\b|scheduled\b)\w+(?:ed|en)\b/i;
const forwardAsk = (text: string): boolean => FORWARD_ASK.test(text) && !pastAsk(text) && !PERFECT_ASK.test(text);

/**
 * A yearless day asked forward (P4(i)): the coming one when it is nearer than
 * the one `yearFor` picked, which is never ahead of today. In December, "the
 * conference starting January 20" is next month's, not the one eleven months
 * back; asked on 08-02, "starting September 15" is this year's, not last
 * year's. Only ever moved forward, and only to the nearer: asked in March,
 * "planned for January 20" stays the January just gone. A question with no
 * forward word keeps `yearFor`'s ("on 5 December" asked in November).
 */
function forwardDay(day: string, text: string, today: string): string {
  if (!forwardAsk(text)) return day;
  const near = nearestYear(day, today);
  return near > today ? near : day;
}

/**
 * A yearless month asked forward (P4(i)), as `forwardDay`: the coming one when
 * its first day is nearer today than the last day of `yearFor`'s. "What's
 * coming up in January" asked in December is the coming January. The month
 * we are in keeps its year.
 */
function forwardMonthYear(month: number, text: string, today: string): number {
  const y = yearFor(month, today);
  if (!forwardAsk(text)) return y;
  const end = lastDayOf(y, month);
  if (end >= today) return y;
  const next = `${String(y + 1).padStart(4, "0")}-${pad(month)}-01`;
  return daysBetween(today, next) < daysBetween(end, today) ? y + 1 : y;
}

/** Is this bound word "through" after a verb of going over ("walk me through")? Then it bounds nothing. */
const throughVerb = (word: string, before: string): boolean => (word === "through" || word === "thru") && THROUGH_VERB.test(before);

/**
 * A `7-8` or a `1/2` with one of these right after it is an amount, not a
 * date: "7-8 hours", "3-4pm", "5-10%", "3/4 cup", "1/2 of the budget" (review
 * of #338, 2026-10-09). Units and a few counting nouns; a decimal tail
 * ("7-8.5 hours") is allowed in front of it.
 */
const QUANTITY_AFTER = new RegExp(
  "^(?:\\.\\d+)?\\s*(?:%|(?:" +
    [
      "seconds?", "secs?", "minutes?", "mins?", "hours?", "hrs?", "hr", "days?", "nights?", "weeks?", "wks?",
      "months?", "mos", "years?", "yrs?", "decades?",
      "a\\.?m\\.?", "p\\.?m\\.?", "o['’]clock",
      "percent", "pct", "times", "x", "reps", "sets", "laps", "pages?", "words", "steps",
      "people", "persons?", "kids", "items", "points?", "pts",
      "km", "kms", "kilomet(?:er|re)s?", "miles?", "mi", "met(?:er|re)s?", "ft", "feet", "foot", "inch(?:es)?",
      "cm", "mm", "yards?", "yds?", "kg", "kgs", "kilos?", "grams?", "lbs?", "pounds?", "oz", "ounces?",
      "cups?", "tbsp", "tsp", "teaspoons?", "tablespoons?", "lit(?:er|re)s?", "ml", "gallons?", "gal", "pints?",
      "quarts?", "servings?", "slices?", "pieces?", "dollars?", "bucks", "cents?", "euros?", "k",
      "mph", "kph", "bpm", "rpm", "mg", "of",
    ].join("|") +
    ")(?![a-z]))",
  "i",
);

/**
 * A word of quantity a few words before "by" or "to": what follows it is a
 * fraction ("cut it by 1/2", "reduced the dose to 1/3"), where "finish by
 * 1/2" is January 2 (review of #338, 2026-10-09).
 */
const FRACTION_BEFORE = new RegExp(
  "\\b(?:" +
    [
      "cut", "cuts", "cutting", "halve[sd]?", "halving", "reduc(?:e|es|ed|ing)", "increas(?:e|es|ed|ing)",
      "decreas(?:e|es|ed|ing)", "divid(?:e|es|ed|ing)", "multipl(?:y|ies|ied|ying)", "grow", "grows", "grew",
      "grown", "growing", "shr(?:ink|inks|ank|unk|inking)", "rais(?:e|es|ed|ing)", "lower(?:s|ed|ing)?",
      "trim(?:s|med|ming)?", "slash(?:es|ed|ing)?", "boost(?:s|ed|ing)?", "scal(?:e|es|ed|ing)",
      "drop(?:s|ped|ping)?", "fall", "falls", "fell", "fallen", "falling", "rise", "rises", "rose", "risen", "rising",
    ].join("|") +
    ")\\b(?:\\s+[a-z'’]+){0,3}\\s+(?:by|to)\\s*$",
  "i",
);

const NUMBER_WORDS: Readonly<Record<string, number>> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, couple: 2, "a couple": 2, "a couple of": 2, few: 3, "a few": 3,
};
const NUMBER_ALT = "\\d{1,3}|a couple of|a couple|a few|couple|few|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|an|a";
/**
 * The near end of a range in front of a count: the "2-" of "2-3 weeks ago",
 * the "3 or " of "3 or 4 days ago". The amount rule passes "2-3" over, so
 * without it the count alone was read ("3 weeks ago", hiding the week two
 * back; review of #345).
 */
const RANGE_FROM = "(?:(\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven)\\s*(?:-|–|/|\\sor\\s|\\sto\\s)\\s*)?";

/** Words that end an event phrase: what follows is the question, not the event. */
const PHRASE_STOP = new Set([
  "what", "when", "where", "who", "why", "how", "which", "did", "do", "does", "was", "were", "is", "are", "we",
  "i", "you", "he", "she", "they", "have", "had", "has", "and", "or", "but", "so",
]);

/** Event "phrases" that are not events: time words a caller cannot search. */
const NOT_EVENTS = new Set([
  "then", "time", "that time", "now", "noon", "midnight", "the time", "this time", "that", "same time",
  // A stretch of time, not an event to search for ("during the week", review of #323).
  "day", "days", "week", "weeks", "weekend", "month", "months", "year", "morning", "afternoon", "evening", "night",
  "years", "period", "time period", "stretch", "meantime", "process", "whole time",
]);

/**
 * Words with no topic of their own (P1, 2026-12-10, the BEAM loss read): our
 * talk itself ("during our chats" means the whole time we have talked, not a
 * day to search for) and things in general ("the upcoming opportunities"). A
 * phrase that is only these, after `GENERIC_LEAD` words, is no event. One with
 * a topic still is: "during our chats about the move" may name a real span,
 * and the anchor searches it (coordinator's review, 2026-12-10).
 */
const GENERIC_NOUNS = new Set([
  "chat", "chats", "conversation", "conversations", "talk", "talks", "discussion", "discussions", "session",
  "sessions", "exchange", "exchanges", "messages", "opportunities", "challenges", "things", "stuff", "events",
  "plans", "work", "times", "periods",
]);

/**
 * Words in front of an "event" phrase that make it a stretch or a kind when
 * nothing with a topic follows them (P1, 2026-12-10): "the recent period",
 * "the upcoming opportunities", "the past few months". "The upcoming launch"
 * is still an event. A closed list.
 */
const GENERIC_LEAD = new Set([
  "past", "recent", "upcoming", "coming", "current", "ongoing", "previous", "prior", "whole", "entire", "various",
  "different", "several", "many", "all", "same", "future", "following", "few", "couple", "of", "a", "our", "my",
  "two", "three", "four", "five", "six",
]);

/** Our talk, then its topic: "chats about the move" searches "move". */
const TALK_ABOUT = /^(?:(?:chat|chats|conversation|conversations|talk|talks|discussion|discussions|session|sessions|exchanges?|messages)\s+)+(?:about|on|over|regarding|around)\s+(?:(?:the|our|my|a|an)\s+)?/i;

/** Is this "event" phrase only a stretch or our talk, with no topic: generic words after generic leads? */
function noTopic(phrase: string): boolean {
  const words = phrase.toLowerCase().split(/\s+/).filter((w) => w.length > 0);
  let i = 0;
  while (i < words.length - 1 && GENERIC_LEAD.has(words[i] as string)) i += 1;
  const left = words.slice(i).join(" ");
  return left.length === 0 || NOT_EVENTS.has(left) || words.slice(i).every((w) => GENERIC_NOUNS.has(w) || NOT_EVENTS.has(w));
}

const SESSION_PHRASES: readonly string[] = [
  "where did we leave off",
  "where we left off",
  "where were we",
  "pick up where",
  "left off",
  "leave off",
  "our most recent session",
  "most recent session",
  "our last session",
  "last session",
  "previous session",
  "earlier session",
  "our last conversation",
  "last conversation",
  "previous conversation",
  "last chat",
  "last time",
];

function monthOf(word: string): number | null {
  const w = word.toLowerCase().replace(/\.$/, "");
  const i = MONTH_NAMES.findIndex((names) => (names as readonly string[]).includes(w));
  return i < 0 ? null : i + 1;
}

function numberOf(word: string): number | null {
  const w = word.toLowerCase().trim();
  if (/^\d+$/.test(w)) return Number(w);
  return NUMBER_WORDS[w] ?? null;
}

const pad = (n: number): string => String(n).padStart(2, "0");

function lastDayOf(year: number, month: number): string {
  return parseCalendarDate(`${String(year)}-${pad(month)}`)?.last ?? `${String(year)}-${pad(month)}-28`;
}

/** `ymd` less `n` calendar months, the day kept where that month has it, else its last day (03-31 → 02-28). */
function monthsBack(ymd: string, n: number): string {
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) - n;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const last = lastDayOf(year, month);
  return Number(last.slice(8)) < d ? last : `${String(year).padStart(4, "0")}-${pad(month)}-${pad(d)}`;
}

/** Monday of the week `ymd` falls in. 1970-01-05 was a Monday. */
function mondayOf(ymd: string): string {
  const since = daysBetween("1970-01-05", ymd);
  return addDays(ymd, -(((since % 7) + 7) % 7));
}

/** The most recent `weekday` (0 = Sunday) strictly before `today`: a week back when today is one. */
function lastWeekday(today: string, weekday: number): string {
  const todays = ((daysBetween("1970-01-04", today) % 7) + 7) % 7;
  const back = (todays - weekday + 7) % 7;
  return addDays(today, -(back === 0 ? 7 : back));
}

function stretched(said: DayWindow, days: number): DayWindow {
  if (days <= 0) return said;
  // An open end stays open: there is nothing past "every day before" to widen into.
  return {
    from: said.from === OPEN_START ? OPEN_START : addDays(said.from, -days),
    to: said.to === OPEN_END ? OPEN_END : addDays(said.to, days),
  };
}

/**
 * The word in front of a date that bounds it — "before 7/22", "since the
 * 2026-09" — and the phrase through the date as written, to take out of the
 * question whole. Null when the date stands alone ("on 7/22", "7/22").
 *
 * `event` when the date names a thing that happened on it rather than a
 * cutoff: "before the 7/22 flight", "after the July 22 launch" (a "the" in
 * front and a word after it that is not the question going on), "after July
 * 22's standup", "after last Saturday's party" (review of #338, 2026-10-09).
 * "After the 4th of July we sailed" is still a cutoff.
 */
function boundOf(text: string, found: string): { bound: Bound; word: string; phrase: string; event: { cue: string; date: string } | null } | null {
  const m = new RegExp(`\\b(${BOUND_ALT})\\s+(the\\s+)?${escape(found)}(['’]s\\b)?`, "i").exec(text);
  if (m === null) return null;
  const word = (m[1] as string).toLowerCase().replace(/\s+/g, " ");
  if (throughVerb(word, text.slice(0, m.index))) return null;
  const bound: Bound =
    word === "before" || word === "prior to" ? "before" : word === "after" ? "after" : word === "since" ? "since" : "through";
  const next = /^\s+([a-z]+)/i.exec(text.slice(m.index + m[0].length))?.[1];
  const possessive = m[3] !== undefined || /['’]s$/i.test(found);
  const named = m[2] !== undefined && next !== undefined && !PHRASE_STOP.has(next.toLowerCase());
  const date = `${found}${m[3] ?? ""}`;
  return { bound, word, phrase: m[0], event: possessive || named ? { cue: `${word} ${m[2] !== undefined ? "the " : ""}${date}`, date } : null };
}

/**
 * A date read off the question — its first and last day, and its stretch
 * standing alone — asked as a whole or bounded by the word in front of it.
 * `cue` is how the header names it, when that is not the text as found.
 * `yearless`: a month and day written without a year, whose year `yearFor`
 * picked by the month alone.
 */
function dated(
  text: string,
  found: string,
  firstDay: string,
  lastDay: string,
  stretch: number,
  today: string,
  opts: { cue?: string; yearless?: boolean } = {},
): TimeAsk {
  const cue = opts.cue ?? found;
  const b = boundOf(text, found);
  if (b === null) {
    // Asked forward, a yearless day is the coming one when that is nearer (P4(i)).
    const day = opts.yearless === true && firstDay === lastDay ? forwardDay(firstDay, text, today) : firstDay;
    return ask(cue, { from: day, to: day === firstDay ? lastDay : day }, stretch, without(text, found));
  }
  // "Since 10/25" asked on 10-03 is last year's 10/25: this year's has not
  // come, so "since" would be empty and "after" only the future. "Before",
  // "until" and "by" keep this year's, which hides nothing that has happened
  // (review of #338, 2026-10-09).
  const roll = opts.yearless === true && (b.bound === "since" || b.bound === "after") && firstDay > today;
  // And the other way: "before", "until" and "by" take the year whose date is
  // NEAREST today — last year's, this year's or next year's. "By 12/20" asked
  // on 10-09 is this year's 12/20, though its month has not begun (review of
  // #345: `yearFor` put it last year, which hid the ten months since); "by
  // 1/5" asked on 12-28 is the coming January's, not the one nearly a year
  // back (the year-end mirror, 2026-10-10); "until Dec 30" asked on Jan 3 is
  // still the one four days back. A cutoff moved ahead hides nothing that has
  // happened. A Feb 29 a year lacks is not a choice.
  // "As of" asks the state on a day that has come (review of #904): "as of
  // 12/20" asked on 10-03 is last year's 12/20, as "since" reads it, never the
  // coming one (which would reach every day through it).
  const asOf = b.word === "as of" || b.word === "as at";
  const moved =
    opts.yearless === true && asOf
      ? firstDay > today
        ? lastCome(firstDay, today)
        : firstDay
      : opts.yearless === true && (b.bound === "before" || b.bound === "through")
        ? nearestYear(firstDay, today)
        : firstDay;
  const first = roll ? lastCome(firstDay, today) : moved;
  const last = roll || moved !== firstDay ? first : lastDay;
  if (b.event !== null) {
    // The date names a thing on that day ("before the 7/22 flight"): the bound
    // keeps that day, where the thing happened, and only the date leaves the
    // question. A cutoff past it would hide the very day asked about.
    const said: DayWindow =
      b.bound === "since" ? { from: first, to: today } : b.bound === "after" ? { from: first, to: OPEN_END } : { from: OPEN_START, to: last };
    return ask(b.event.cue, said, b.bound === "since" ? stretch : 0, without(text, b.event.date));
  }
  const said: DayWindow =
    b.bound === "since"
      ? { from: first, to: today }
      : b.bound === "before"
        ? { from: OPEN_START, to: addDays(first, -1) }
        : b.bound === "after"
          ? { from: addDays(last, 1), to: OPEN_END }
          : { from: OPEN_START, to: last };
  // "since" keeps the stretch it always had; a cutoff the person named is exact.
  return ask(`${b.word} ${cue}`, said, b.bound === "since" ? stretch : 0, without(text, b.phrase));
}

/** A month named without a year: this year's when it has begun, else last year's. */
function yearFor(month: number, today: string): number {
  const [y, m] = today.split("-").map(Number) as [number, number];
  return month <= m ? y : y - 1;
}

/**
 * The month and day of `day` in whichever year puts it nearest `today`: last
 * year, this year or next. On a tie the later (it hides less, under a cutoff);
 * a year with no such day (a Feb 29) is skipped, and with none left, `day`.
 */
function nearestYear(day: string, today: string): string {
  const year = Number(today.slice(0, 4));
  let best = day;
  let gap = Number.POSITIVE_INFINITY;
  for (const y of [year - 1, year, year + 1]) {
    const candidate = `${String(y).padStart(4, "0")}${day.slice(4)}`;
    if (!isDay(candidate)) continue;
    const away = Math.abs(daysBetween(candidate, today));
    if (away <= gap) {
      best = candidate;
      gap = away;
    }
  }
  return best;
}

/**
 * The most recent time the month and day of `day` came round, on or before
 * `today`: a year back, or further for a Feb 29 (a year with none is skipped).
 */
function lastCome(day: string, today: string): string {
  const monthDay = day.slice(4);
  for (let y = Number(day.slice(0, 4)) - 1; y >= 1; y--) {
    const back = `${String(y).padStart(4, "0")}${monthDay}`;
    if (back <= today && isDay(back)) return back;
  }
  return day;
}

/**
 * Is this `M-D` or `M/D` an amount rather than a date? A price ("$5-10"), a
 * number with a unit after it ("7-8 hours", "3/4 cup", "1/2 of it"), or a
 * common fraction after a word of quantity ("cut it by 1/2", "reduced to
 * 1/3": a slash, no year, smaller over at most 10). Otherwise a date, so
 * "finish by 1/2" is still January 2 (review of #338, 2026-10-09). A number
 * written with a leading zero ("09-28 minutes", "7/08 people") is a date:
 * no amount is written that way (review of #345).
 */
function isQuantity(text: string, m: RegExpExecArray): boolean {
  if (/^0\d$/.test(m[1] as string) || /^0\d$/.test(m[2] as string)) return false;
  const before = text.slice(0, m.index);
  if (/[$£€]$/.test(before)) return true;
  if (QUANTITY_AFTER.test(text.slice(m.index + m[0].length))) return true;
  const over = Number(m[1]);
  const under = Number(m[2]);
  return m[3] === undefined && m[0].includes("/") && over < under && under <= 10 && FRACTION_BEFORE.test(before);
}

/** The first `M-D` / `M/D` (a `/YYYY` after it allowed) in `text` that is not an amount. */
function firstShortDate(text: string): RegExpExecArray | null {
  const re = /\b(\d{1,2})[-/](\d{1,2})(?:[-/](\d{4}))?\b/g;
  for (let m = re.exec(text); m !== null; m = re.exec(text)) {
    if (!isQuantity(text, m)) return m;
  }
  return null;
}

/**
 * One end of a range as written (`rangeAsk`): a whole date, a month and day,
 * or a bare day ("12" in "between 12 and 18 October") with no month of its
 * own. Every alternative is anchored on a word edge; the bare day comes last,
 * so "12 October" is read whole before "12" alone.
 */
const RANGE_END = new RegExp(
  [
    "\\b(\\d{4})-(\\d{2})-(\\d{2})\\b",
    `\\b(${MONTH_ALT})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4})\\b)?`,
    `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_ALT})\\b\\.?(?:,?\\s+(\\d{4})\\b)?`,
    "\\b(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}))?\\b",
    // P1 (2026-12-10, TW1's live read): an `M-D` as an end, "between 12-02 and
    // 12-08". Not one a month name follows: "12-18 October" is two days of October.
    `\\b(\\d{1,2})-(\\d{1,2})\\b(?![-/]\\d)(?!\\s+(?:of\\s+)?(?:${MONTH_ALT})\\b)`,
    "\\b(\\d{1,2})(?:st|nd|rd|th)?\\b",
    // S2 (2026-12-03): a year alone, and a month with no day, as the coarse
    // ends of "between August 2025 and February 2026" (`coarseRange`). Last,
    // so a month with a day is read whole first. A part of the month in front
    // is the end's too (P1, 2026-12-10): "between March and early May".
    "\\b((?:19|20)\\d{2})\\b(?![-/]\\d)",
    `\\b(?:(${PART_ALT})[\\s-]+)?(${MONTH_ALT})\\b\\.?(?:,?\\s+(\\d{4})\\b)?`,
  ].join("|"),
  "gi",
);

interface RangeEnd {
  readonly at: number;
  readonly end: number;
  /** "day": a date or a bare day; "month": a month with no day; "year": a year alone. */
  readonly kind: "day" | "month" | "year";
  /** The day of the month; 0 for a month or a year end. */
  readonly day: number;
  readonly month: number | null;
  readonly year: number | null;
  /** A month end's part ("early May"), as `partOf` reads it; absent for the whole month. */
  readonly part?: MonthPart;
}

/** The ends `RANGE_END` finds in `text`, in order; a token that is no end (an amount, a lowercase "may") is left out. */
function rangeEnds(text: string): RangeEnd[] {
  const out: RangeEnd[] = [];
  RANGE_END.lastIndex = 0;
  for (let m = RANGE_END.exec(text); m !== null; m = RANGE_END.exec(text)) {
    const at = m.index;
    const end = at + m[0].length;
    const after = text.slice(end);
    const num = (i: number): number | null => (m?.[i] === undefined ? null : Number(m[i]));
    if (m[1] !== undefined) {
      out.push({ at, end, kind: "day", day: Number(m[3]), month: Number(m[2]), year: Number(m[1]) });
    } else if (m[4] !== undefined || m[8] !== undefined) {
      const name = (m[4] ?? m[8]) as string;
      // "may" as a month asks a capital, as "in May" does: "3 and 5 may be" is not May.
      if (name.toLowerCase() === "may" && !/\bMay\b/.test(m[0])) continue;
      out.push({ at, end, kind: "day", day: Number(m[5] ?? m[7]), month: monthOf(name), year: num(m[4] !== undefined ? 6 : 9) });
    } else if (m[10] !== undefined) {
      // An `M/D` that is an amount ("3/4 cup") is no end; `isQuantity` reads groups 1-3.
      const shaped = Object.assign([m[0], m[10], m[11], m[12]], { index: at, input: text }) as unknown as RegExpExecArray;
      if (isQuantity(text, shaped)) continue;
      out.push({ at, end, kind: "day", day: Number(m[11]), month: Number(m[10]), year: num(12) });
    } else if (m[13] !== undefined) {
      // An `M-D` that is an amount ("3-4 days", "$5-10") is no end, as for `M/D`.
      const shaped = Object.assign([m[0], m[13], m[14], undefined], { index: at, input: text }) as unknown as RegExpExecArray;
      if (isQuantity(text, shaped)) continue;
      out.push({ at, end, kind: "day", day: Number(m[14]), month: Number(m[13]), year: null });
    } else if (m[15] !== undefined) {
      // A bare day with an amount or a clock after it ("7 people", "7:30") is no end.
      if (QUANTITY_AFTER.test(after) || /^:\d/.test(after)) continue;
      out.push({ at, end, kind: "day", day: Number(m[15]), month: null, year: null });
    } else if (m[16] !== undefined) {
      // A year alone; a price ("$2000") is none.
      if (/[$£€]$/.test(text.slice(0, at))) continue;
      out.push({ at, end, kind: "year", day: 0, month: null, year: Number(m[16]) });
    } else if (m[18] !== undefined) {
      const name = m[18];
      if (name.toLowerCase() === "may" && !/\bMay\b/.test(m[0])) continue;
      const part = m[17] === undefined ? undefined : partOf(m[17]);
      out.push({ at, end, kind: "month", day: 0, month: monthOf(name), year: num(19), ...(part === undefined ? {} : { part }) });
    }
  }
  return out;
}

/** Month and day as one number, for comparing two ends within a year. */
const monthDay = (month: number, day: number): number => month * 100 + day;

/**
 * A RANGE OF DAYS the question names (2026-11-13, the wren findings' P1): "between
 * 12 and 18 October", "from 12 October to 18 October", "Oct 12-18" — one window
 * from the first day through the second, exact, the whole phrase out of the
 * question. Null when no two ends make one (the header's **ranges**).
 */
function rangeAsk(text: string, today: string): TimeAsk | null {
  const ends = rangeEnds(text);
  for (let i = 0; i + 1 < ends.length; i += 1) {
    const a = ends[i] as RangeEnd;
    let b = ends[i + 1] as RangeEnd;
    if (a.kind !== "day" || b.kind !== "day") {
      const coarse = coarseRange(text, today, a, b);
      if (coarse !== null) return coarse;
      continue;
    }
    if (a.month === null && b.month === null) continue;
    const tail = text.slice(b.end);
    // A day number right after the second end starts a date of its own: "sets
    // of 8 - 12 Oct 3" is October 3, not the 8th to the 12th (review of #815).
    if (/^\s+\d{1,2}\b/.test(tail)) continue;
    if (b.month === null) {
      // A bare second day ends a range only at the text's end, before
      // punctuation, or before a year, which is then both ends' ("Oct 12-18
      // 2025"); a word after it makes the pair an amount ("Nov 1 - 5 tasks
      // left", "Oct 5 - 12 attendees"; review of #815).
      const year = /^,?\s+(\d{4})\b/.exec(tail);
      if (year !== null) b = { ...b, end: b.end + year[0].length, year: Number(year[1]) };
      else if (!/^\s*(?:$|[^\w\s])/.test(tail) && !RANGE_GOES_ON.test(tail)) continue;
    }
    const gap = text.slice(a.end, b.at);
    const before = text.slice(0, a.at);
    const between = /\bbetween\s+(?:the\s+)?$/i.exec(before);
    let start: number;
    if (between !== null) {
      // A comma may come before "and": "between Dec 01, 2025, and Mar 15, 2026" (S2).
      if (!BETWEEN_GAP.test(gap)) continue;
      start = between.index;
    } else {
      // A comma may follow a year written on the first end: "from Nov 3, 2026,
      // to Nov 9, 2026" (HR2, OM10's P-D: was Nov 3 alone).
      const comma = a.year !== null ? ",?" : "";
      if (!new RegExp(`^(?:${comma}\\s+(?:to|through|thru|till|until)\\s+(?:the\\s+)?|\\s*[-–—]\\s*)$`, "i").test(gap)) continue;
      const from = /\bfrom\s+(?:the\s+)?$/i.exec(before);
      const the = /\bthe\s+$/i.exec(before);
      start = from !== null ? from.index : the !== null ? the.index : a.at;
    }
    const m1 = a.month ?? (b.month as number);
    const m2 = b.month ?? m1;
    // One month, the second day before the first ("October 20 - 3 things",
    // "between 18 and 12 October"): no range. Only a new month rolls a year.
    if (m1 === m2 && b.day < a.day && (a.year === null || b.year === null || a.year === b.year)) continue;
    let y1: number;
    let y2: number;
    if (a.year !== null && b.year !== null) {
      y1 = a.year;
      y2 = b.year;
    } else if (a.year !== null) {
      y1 = a.year;
      y2 = monthDay(m2, b.day) < monthDay(m1, a.day) ? y1 + 1 : y1;
    } else if (b.year !== null) {
      y2 = b.year;
      y1 = monthDay(m1, a.day) > monthDay(m2, b.day) ? y2 - 1 : y2;
    } else {
      y1 = yearFor(m1, today);
      // Asked forward with no bound word in front, the coming one when nearer (P4(i)).
      if (!new RegExp(`\\b(${BOUND_ALT})\\s+$`, "i").test(text.slice(0, start))) {
        const ahead = forwardDay(`${String(y1).padStart(4, "0")}-${pad(m1)}-${pad(a.day)}`, text, today);
        y1 = Number(ahead.slice(0, 4));
      }
      y2 = monthDay(m2, b.day) < monthDay(m1, a.day) ? y1 + 1 : y1;
    }
    const from = `${String(y1).padStart(4, "0")}-${pad(m1)}-${pad(a.day)}`;
    const to = `${String(y2).padStart(4, "0")}-${pad(m2)}-${pad(b.day)}`;
    if (parseCalendarDate(from)?.precision !== "day" || parseCalendarDate(to)?.precision !== "day" || to < from) continue;
    // A year this read rolled to run forward is a year-end crossing only when
    // short: "between 3/4 and 1/2" is no ten-month window (review of #815).
    const yearsWritten = a.year !== null && b.year !== null;
    if (!yearsWritten && y2 > y1 && daysBetween(from, to) > RANGE_ROLL_DAYS) continue;
    // A bound word in front bounds the range (review of #815): "by
    // 10/12-10/18" is through 10-18, "since Oct 12-18" from 10-12 to today.
    const found = new RegExp(`\\b(${BOUND_ALT})\\s+$`, "i").exec(text.slice(0, start));
    const bound = found !== null && throughVerb((found[1] as string).toLowerCase(), text.slice(0, found.index)) ? null : found;
    if (bound !== null) {
      const word = (bound[1] as string).toLowerCase().replace(/\s+/g, " ");
      // "Since" or "after" a range not yet come this year is last year's, as for one date (`dated`).
      if ((word === "since" || word === "after") && a.year === null && b.year === null && from > today) {
        const back = (d: string): string => `${String(Number(d.slice(0, 4)) - 1).padStart(4, "0")}${d.slice(4)}`;
        if (isDay(back(from)) && isDay(back(to))) return ask(text.slice(bound.index, b.end), word === "since" ? { from: back(from), to: today } : { from: addDays(back(to), 1), to: OPEN_END }, 0, without(text, text.slice(bound.index, b.end)));
      }
      // "As of" a range not yet come this year is last year's, as for one date (review of #904).
      if ((word === "as of" || word === "as at") && a.year === null && b.year === null && from > today) {
        const back = (d: string): string => `${String(Number(d.slice(0, 4)) - 1).padStart(4, "0")}${d.slice(4)}`;
        if (isDay(back(to))) return ask(text.slice(bound.index, b.end), { from: OPEN_START, to: back(to) }, 0, without(text, text.slice(bound.index, b.end)));
      }
      const said: DayWindow =
        word === "before" || word === "prior to"
          ? { from: OPEN_START, to: addDays(from, -1) }
          : word === "after"
            ? { from: addDays(to, 1), to: OPEN_END }
            : word === "since"
              ? { from, to: today }
              : { from: OPEN_START, to };
      const phrase = text.slice(bound.index, b.end);
      return ask(phrase, said, 0, without(text, phrase));
    }
    const phrase = text.slice(start, b.end);
    return ask(phrase, { from, to }, 0, without(text, phrase));
  }
  return null;
}

/** The words between the two ends of "between … and …", a comma before "and" allowed (S2). */
const BETWEEN_GAP = /^\s*,?\s+and\s+(?:the\s+)?$/i;

/**
 * A RANGE OF MONTHS OR YEARS (S2, 2026-12-03, the HaluMem "between" read):
 * "between August 2025 and February 2026", "between March and May", "from
 * March through May", "between Dec 1 and March", "between 2024 and 2025" —
 * from the first day of the first end to the last day of the second, exact.
 * Only inside "between … and …" or "from … to / through / thru / till / until
 * / –": a month alone is a range end only when the question frames it as
 * one ("March to May" alone is not read). A year pairs only with a year, and
 * the second ends the range only as a bare second day does (the text's end,
 * punctuation, or `RANGE_GOES_ON`): "between 2000 and 2020 employees" is an
 * amount; a bare day
 * ("between 3 and May") pairs with no month end. Years as `rangeAsk` reads
 * them: written on one end only, the other end's is moved so the range runs
 * forward; written on neither, the first end's is `yearFor`'s (the one that
 * has begun) and the second end comes on or after it, so "between November
 * and February" crosses the new year. A range that runs backward is none.
 * No `RANGE_ROLL_DAYS` cap: a month named is a month meant, not an `M/D`
 * that might be an amount.
 */
function coarseRange(text: string, today: string, a: RangeEnd, b: RangeEnd): TimeAsk | null {
  const gap = text.slice(a.end, b.at);
  const before = text.slice(0, a.at);
  const between = /\bbetween\s+(?:the\s+)?$/i.exec(before);
  const fromWord = /\bfrom\s+(?:the\s+)?$/i.exec(before);
  let start: number;
  if (between !== null) {
    if (!BETWEEN_GAP.test(gap)) return null;
    start = between.index;
  } else if (fromWord !== null) {
    if (!/^(?:\s+(?:to|through|thru|till|until)\s+(?:the\s+)?|\s*[-–—]\s*)$/i.test(gap)) return null;
    start = fromWord.index;
  } else if (/^\s+(?:through|thru)\s+$/i.test(gap) && a.kind === "month" && b.kind === "month") {
    // "January through March" asks a range without "from" (fix round of #985);
    // "March to May" alone stays unread (S2).
    start = a.at;
  } else {
    return null;
  }
  // A possessive after the second end names a thing, not a range end:
  // "from May to June's wedding" (review of #934).
  if (/^['’]s\b/i.test(text.slice(b.end))) return null;
  let from: string;
  let to: string;
  if (a.kind === "year" || b.kind === "year") {
    if (a.kind !== "year" || b.kind !== "year" || a.year === null || b.year === null) return null;
    // Unitless amounts are not years (review of #934): a second year past the
    // next few, or a counting noun right before the range ("rent between 1900
    // and 2000").
    if (b.year > Number(today.slice(0, 4)) + YEAR_RANGE_AHEAD) return null;
    if (COUNTING_BEFORE.test(text.slice(0, start))) return null;
    // A year ends the range only where the text ends, before punctuation, or
    // before a word that goes on with the question, as a bare second day does:
    // "between 2000 and 2020 employees" is an amount.
    const tail = text.slice(b.end);
    if (!/^\s*(?:$|[^\w\s])/.test(tail) && !RANGE_GOES_ON.test(tail)) return null;
    from = `${String(a.year)}-01-01`;
    to = `${String(b.year)}-12-31`;
  } else {
    // A month on both ends; a day on one of them at most (two days are `rangeAsk`'s).
    if (a.month === null || b.month === null) return null;
    const m1 = a.month;
    const m2 = b.month;
    // A part of a month on an end narrows it (P1): "between March and early May" ends on 05-10.
    const d1 = a.kind === "day" ? a.day : Number(partDays(2000, m1, a.part).from.slice(8));
    const d2 = b.kind === "day" ? b.day : b.part === undefined ? 31 : Number(partDays(2000, m2, b.part).to.slice(8));
    const k1 = monthDay(m1, d1);
    const k2 = monthDay(m2, d2);
    let y1: number;
    let y2: number;
    if (a.year !== null && b.year !== null) {
      y1 = a.year;
      y2 = b.year;
    } else if (a.year !== null) {
      y1 = a.year;
      y2 = k2 < k1 ? y1 + 1 : y1;
    } else if (b.year !== null) {
      y2 = b.year;
      y1 = k1 > k2 ? y2 - 1 : y2;
    } else {
      // Asked forward, the coming one when nearer (P4(i)).
      y1 = forwardMonthYear(m1, text, today);
      y2 = k2 < k1 ? y1 + 1 : y1;
      // A range across the year end whose start month has come this year,
      // asked about the past, is the one just gone (review of #934): "what
      // happened between November and February" asked 12-03 is 2025-11 to
      // 2026-02, not the season only begun. Asked 01-15, `yearFor` already
      // puts November last year; a plan ("what's on between November and
      // February") keeps the coming one.
      if (y2 > y1 && m1 <= Number(today.slice(5, 7)) && RANGE_PAST.test(text)) {
        y1 -= 1;
        y2 -= 1;
      }
    }
    from = `${String(y1).padStart(4, "0")}-${pad(m1)}-${pad(d1)}`;
    to = b.kind === "day" ? `${String(y2).padStart(4, "0")}-${pad(m2)}-${pad(b.day)}` : partDays(y2, m2, b.part).to;
    if (parseCalendarDate(from)?.precision !== "day" || parseCalendarDate(to)?.precision !== "day") return null;
  }
  if (to < from) return null;
  const phrase = text.slice(start, b.end);
  return ask(phrase, { from, to }, 0, without(text, phrase));
}

/** How far past this year a year-only range may end (review of #934): further is an amount. */
const YEAR_RANGE_AHEAD = 5;

/** A counting noun right before a range of bare numbers: "rent between 1900 and 2000" is money, not years. */
const COUNTING_BEFORE = /\b(?:rent|price|prices|cost|costs|budget|salary|pay|income)\s+$/i;

/**
 * After a bare second day, the words that go on with the question rather than
 * count something (second review of #815): "Oct 12-18 at the cabin", "from
 * Oct 12 to 18 with the kids". A noun or an amount after it is still no
 * range ("Oct 5 - 12 attendees"). A closed list.
 */
const RANGE_GOES_ON = new RegExp(
  "^\\s+(?:" +
    [
      "at", "with", "in", "on", "for", "to", "from", "of", "about", "near", "by", "around", "over", "across", "before", "after",
      "and", "or", "but", "so", "then", "when", "while", "during", "because", "if", "whether",
      "we", "i", "you", "they", "he", "she", "it", "us", "me", "them",
      "the", "a", "an", "my", "our", "your", "their", "his", "her", "its", "this", "that",
      "did", "do", "does", "was", "were", "is", "are", "will", "would", "should", "could", "can", "have", "had", "has",
      "what", "who", "where", "how", "which", "why",
    ].join("|") +
    ")\\b",
  "i",
);

/** The longest a range rolled into the next year may run: a year-end crossing, about two months (review of #815). */
const RANGE_ROLL_DAYS = 62;

/** Remove `found` (and a preposition just before it) from `text`, once. */
function without(text: string, found: string): string {
  const at = text.toLowerCase().indexOf(found.toLowerCase());
  if (at < 0) return text;
  let start = at;
  const before = text.slice(0, at);
  const prep = /\b(?:on|in|from|since|around|during|at|of|over|for|between)\s+$/i.exec(before);
  if (prep !== null) start = at - prep[0].length;
  return `${text.slice(0, start)} ${text.slice(at + found.length)}`.replace(/\s+/g, " ").trim();
}

function ask(
  cue: string,
  said: DayWindow | null,
  stretch: number,
  rest: string,
  extra: { clock?: TimeAsk["clock"]; anchor?: TimeAnchor | null; soft?: true; bareClock?: true; guessed?: true } = {},
): TimeAsk {
  return {
    cue,
    said,
    window: said === null ? null : stretched(said, stretch),
    stretch,
    clock: extra.clock ?? null,
    anchor: extra.anchor ?? null,
    // A soft word left beside another time ("recently, in September") asks
    // nothing of its own: it is not a word to search for (review of #544).
    rest: rest.replace(SOFT_WORDS_ALL, " ").replace(/\s+/g, " ").trim(),
    ...(extra.soft === true ? { soft: true as const } : {}),
    ...(extra.bareClock === true ? { bareClock: true as const } : {}),
    ...(extra.guessed === true ? { guessed: true as const } : {}),
  };
}

/**
 * DOES THIS QUESTION NAME A TIME — and if so, which window, how far it
 * stretches, and what is left of the question without it? Null when it names
 * none. Pure.
 */
export function readTimeAsk(text: string, clock: { now: number; zone: string }): TimeAsk | null {
  const first = readOne(text, clock);
  if (first === null) return null;
  const today = localDate(clock.now, clock.zone);
  let read = listOf(text, first, clock) ?? first;
  // A WORD THAT BOUNDS A DATE BOUNDS A DAY'S NAME TOO (2026-12-26): "before
  // today", "since last week", "as of yesterday", and "since I started again
  // three weeks ago". Read as the day alone, "as of today" held only what was
  // told today. A day still to come keeps its own reading ("by tomorrow",
  // "after next week"): it reads reminder dates. "The day before yesterday" and
  // "the week before last week" bound nothing.
  // A MONTH OR A YEAR STILL TO COME IS BOUNDED TOO (review of #1216): "by next
  // March" is every day through March, not March alone, which hid everything
  // told so far; "before next year", "until next month", "after next year".
  const coarse = COARSE_NAMED.test(read.cue);
  if (read.said !== null && read.anchor === null && read.soft !== true && read.clock === null && read.said.from !== OPEN_START && read.said.to !== OPEN_END && (read.said.from <= today || coarse)) {
    const lead = text.slice(0, text.toLowerCase().indexOf(read.cue.toLowerCase()));
    const bound = boundOf(text, read.cue);
    if (bound !== null) {
      const counted = /\b(?:day|night|morning|evening|week|weekend|month|year)s?\s+(?:before|after|prior\s+to)\s+(?:the\s+)?$/i.test(lead);
      const ahead = read.said.from > today;
      // "Since next year" asks nothing.
      if (!counted && !(ahead && bound.bound === "since") && (ahead || !(bound.bound === "after" && read.said.to >= today))) read = dated(text, read.cue, read.said.from, read.said.to, read.stretch, today);
    } else if (/\bago$/i.test(read.cue) && /\bsince\b[^,.;?!]*$/i.test(lead)) {
      read = ask(`since ${read.cue}`, { from: read.said.from, to: today }, read.stretch, read.rest);
    }
  }
  // A LANDMARK, NOT A FENCE (P1, 2026-12-10, the BEAM loss read): in "how
  // long after I had saved $1,200 by early June did I reach the goal?" the
  // time places one of two events; the other lies outside it, and a window
  // that filters cut it. Read as a soft word is: inside it first, nothing
  // filtered by date.
  // A window still to come ("how many days until the dentist next week") keeps
  // its own reading: it reads reminder dates, which a soft window does not.
  const ahead = read.said !== null && read.said.to !== OPEN_END && read.said.to > localDate(clock.now, clock.zone);
  if (read.said !== null && read.anchor === null && !ahead && INTERVAL_ASK.test(text)) return { ...read, soft: true };
  return read;
}

/** A month or a year named from today, as a cue: "next March", "next year", "next month", "October next year". */
const COARSE_NAMED = new RegExp(`^(?:(?:last|this|next)\\s+(?:year|month|${MONTH_ALT})|(?:${MONTH_ALT})\\b\\.?,?\\s+(?:of\\s+)?(?:last|this|next)\\s+year)$`, "i");

/**
 * A question about the time BETWEEN two things (P1, 2026-12-10): "how long
 * after", "how many days between", "how much time passed before", "how many
 * weeks since", "how many days passed". "How long" alone ("how long did I run
 * last week") is no such question: its time is the fence. A closed list.
 */
const INTERVAL_ASK =
  /\bhow\s+(?:long|much\s+time|many\s+(?:days|weeks|months|years|hours|minutes))\b[^?]*?\b(?:after|before|between|since|until|till|passed|elapsed|went\s+by|later|earlier)\b|\b(?:days|weeks|months|years|time)\s+(?:passed|elapsed|went\s+by)\b/i;

/**
 * A LIST OF TIMES (P1, 2026-12-10, the BEAM loss read and TW1's live read):
 * "April 6-7 and April 8", "Jan 5, Feb 3, and Mar 1", "10-16 and 11-07", "in
 * November and December", "yesterday and today". One window holds them all,
 * from the first one's first day to the last one's last (the days between
 * come too: a window is one stretch). Only days and stretches with both ends
 * (not a cutoff, an anchor, a soft word or a clock), each item right after
 * the one before, joined by a comma, "and", "or" or "&". An item with no year
 * written is the first time it comes on or after the item before it ("in
 * December and January" is the January after; a roll into the next year only
 * within `RANGE_ROLL_DAYS`, as a range's); one with a year written that runs
 * backward ends the list. A preposition on the first ("in November")
 * is read onto the next ("December"). Null when no list follows.
 */
function listOf(text: string, first: TimeAsk, clock: { now: number; zone: string }): TimeAsk | null {
  if (!listable(first)) return null;
  const at = text.toLowerCase().indexOf(first.cue.toLowerCase());
  if (at < 0) return null;
  const prep = /^(in|during|over|throughout)\s+/i.exec(first.cue)?.[1];
  let end = at + first.cue.length;
  let said = first.said as DayWindow;
  let item = said;
  let stretch = first.stretch;
  let joined = 0;
  let rolled = false;
  let prevCue = first.cue;
  for (let i = 0; i < LIST_MAX; i += 1) {
    const join = LIST_JOIN.exec(text.slice(end));
    if (join === null) break;
    const tail = text.slice(end + join[0].length);
    if (tail.trim().length === 0) break;
    const starts = (probe: string, t: TimeAsk | null): t is TimeAsk => t !== null && probe.toLowerCase().startsWith(t.cue.toLowerCase());
    let next = readOne(tail, clock, text);
    let extra = 0;
    if (!starts(tail, next)) {
      if (prep === undefined) break;
      const probe = `${prep} ${tail}`;
      next = readOne(probe, clock, text);
      if (!starts(probe, next)) break;
      extra = prep.length + 1;
    }
    if (!listable(next)) break;
    // "3-4 and 5-6" are amounts as often as days (fix round of #985): a bare
    // number pair joins a list only when it reads as a date (`listedDates`).
    if (!listedDates(prevCue, next.cue)) break;
    let w = next.said as DayWindow;
    // A time named from today ("this year" after "last year") has its year, as one written out does.
    if (/\b\d{4}\b/.test(next.cue) || /\b(?:last|this|next|past|coming)\b/i.test(next.cue)) {
      // Years named from today, or written out, in any order are both meant ("this year and last year",
      // "in 2026 and 2025": review of #1216); a date with its year that runs backward still ends the list.
      const years = (cue: string): boolean => /\byear\b/i.test(cue) || /^(?:(?:back\s+in|in|during|throughout|the\s+year)\s+)?(?:19|20)\d{2}$/i.test(cue.trim());
      if (w.from < item.from && !(years(next.cue) && years(prevCue))) break;
    } else {
      const placed = onOrAfter(w, item.from);
      if (placed === null) break;
      // A roll into the next year is a year-end crossing only when short, as in a range (`RANGE_ROLL_DAYS`):
      // "3/4 and 1/2" is no ten-month list.
      if (placed.from.slice(0, 4) > item.from.slice(0, 4) && daysBetween(item.from, placed.to) > RANGE_ROLL_DAYS) break;
      if (placed.from.slice(0, 4) > item.from.slice(0, 4)) rolled = true;
      w = placed;
    }
    said = { from: w.from < said.from ? w.from : said.from, to: w.to > said.to ? w.to : said.to };
    item = w;
    stretch = Math.max(stretch, next.stretch);
    end += join[0].length + next.cue.length - extra;
    prevCue = next.cue;
    joined += 1;
  }
  if (joined === 0) return null;
  const phrase = text.slice(at, end);
  // Rolled into the next year and past today in a question about the past,
  // with no year written: the one just gone ("what happened in December and
  // January", asked in December, is last December and this January; fix round
  // of #985), as a range across the year end is (`coarseRange`).
  const today = localDate(clock.now, clock.zone);
  if (rolled && said.to > today && said.to !== OPEN_END && !/\b\d{4}\b/.test(phrase) && RANGE_PAST.test(text)) {
    const back = (d: string): string => `${String(Number(d.slice(0, 4)) - 1).padStart(4, "0")}${d.slice(4)}`;
    if (isDay(back(said.from)) && isDay(back(said.to))) said = { from: back(said.from), to: back(said.to) };
  }
  return ask(phrase, said, stretch, without(text, phrase));
}

/** A bare number pair: "3-4", "12/13". */
const BARE_PAIR = /^(\d{1,2})[-/](\d{1,2})$/;

/** A cue that is a bare number pair ("3-4", "5/6") only when it reads as a date alone: a leading zero or a day past 12. */
function plainlyDate(cue: string): boolean {
  const m = BARE_PAIR.exec(cue.trim());
  if (m === null) return true;
  return /^0\d$/.test(m[1] as string) || /^0\d$/.test(m[2] as string) || Number(m[2]) > 12;
}

/**
 * May two neighbouring list items both be read as dates? Yes when each reads
 * as a date alone (`plainlyDate`). Two bare pairs also do when either one
 * reads as a date alone, or both name the same month (POLISH 12-17, the AS1/P1
 * read: "12-12 and 12-13" and "12-10, 12-11" were 12-12 and 12-10 alone,
 * since neither "12-12" nor "12-10" has a leading zero or a day past 12).
 * "3-4 and 5-6", two months and no plain date, does not join a list.
 */
function listedDates(a: string, b: string): boolean {
  if (plainlyDate(a) && plainlyDate(b)) return true;
  const ma = BARE_PAIR.exec(a.trim());
  const mb = BARE_PAIR.exec(b.trim());
  if (ma === null || mb === null) return false;
  return plainlyDate(a) || plainlyDate(b) || Number(ma[1]) === Number(mb[1]);
}

/** The most items a list joins. */
const LIST_MAX = 6;

/** What joins two items of a list: a comma, "and", "or", "&", with a preposition or "the" after it. */
const LIST_JOIN = /^\s*(?:,\s*(?:(?:and|or|&)\s+)?|\s+(?:and|or|&)\s+)(?:(?:on|in|for|from|during|over)\s+)?(?:the\s+)?/i;

/** May this time be an item of a list: days or a stretch with both ends, not a cutoff, an anchor, a soft word or a clock. */
function listable(t: TimeAsk | null): t is TimeAsk {
  return t !== null && t.said !== null && t.anchor === null && t.soft !== true && t.clock === null && t.said.from !== OPEN_START && t.said.to !== OPEN_END;
}

/** `w` moved by whole years to the first time it starts on or after `from`; null when a day it holds is missing that year (a Feb 29). */
function onOrAfter(w: DayWindow, from: string): DayWindow | null {
  const shift = (d: string, years: number): string => `${String(Number(d.slice(0, 4)) + years).padStart(4, "0")}${d.slice(4)}`;
  let years = Number(from.slice(0, 4)) - Number(w.from.slice(0, 4));
  if (shift(w.from, years) < from) years += 1;
  const moved = { from: shift(w.from, years), to: shift(w.to, years) };
  return isDay(moved.from) && isDay(moved.to) ? moved : null;
}

/** Not followed by a possessive: "last year's taxes", "2026's budget" and "last December's trip" name a thing. */
const NOT_POSSESSIVE = "(?!['’]s\\b)";
/** Not the last or next year OF something: "the last year of school", "my last year at the mill", "her next year". */
const NOT_OF_SOMETHING = "(?<!\\b(?:the|my|his|her|their|our|your|its|a|that|whose|final|first)\\s)";

/** The first and last day of a calendar year. */
function yearDays(year: number): DayWindow {
  const y = String(year).padStart(4, "0");
  return { from: `${y}-01-01`, to: `${y}-12-31` };
}

/**
 * The days of a year as a question asks them: the whole calendar year, but
 * the year we are in, asked about the past ("what did we do this year", "what
 * happened in 2027" asked in 2027), ends today, as "this week" and "this
 * month" do. A window that reaches past today reads reminder dates
 * (`mcp/facts.ts`), and what was done this year is not what is due in it.
 * Asked any other way ("my goals this year", "what's due in 2027") it is the
 * whole year, so a plan or a reminder dated later in it is inside. Past verbs
 * only (`RANGE_PAST`): "what was planned for this year" and "what were my
 * goals this year" ask about plans, and keep the whole year.
 */
function yearAsked(year: number, text: string, today: string): DayWindow {
  const whole = yearDays(year);
  return year === Number(today.slice(0, 4)) && RANGE_PAST.test(text) ? { from: whole.from, to: today } : whole;
}

/** The earliest year a number after "in" or "during" is read as; further back is no year anyone asks a memory about. */
const YEAR_FIRST = 1900;
/** The earliest year a number standing alone is read as (the whole question is "2026"). */
const BARE_YEAR_FIRST = 1990;

/**
 * The words that make a four-digit number a year when they stand right before
 * it: "in 2026", "during 2026", "throughout 2026", "back in 2025", "the year
 * 2026". A closed list. A word that bounds a date is one too (`BOUND_ALT`,
 * but "up to", which counts). Not "for" ("taxes for 2026", "sold it for
 * 2000"), not "from" ("the lease contract from 2024" names the contract; only
 * "from 2026 on / onward" is a time, since 2026), and not "year" alone ("tax
 * year 2025", "fiscal year 2026", "model year 2019" name a thing; review of
 * #1216).
 */
const YEAR_LEAD = /\b(?:back\s+in|in|during|throughout|the\s+year)\s+(?:the\s+year\s+)?$/i;
const YEAR_LEAD_BOUND = /\b(?:prior to|up until|as of|as at|through|thru|before|after|since|until|till|by)\s+(?:the\s+)?$/i;

/**
 * A MONTH NAMED FROM TODAY (2026-12-31): "last December" is the most recent
 * December BEFORE the month we are in, so asked in January 2027 it is
 * December 2026, and asked in December 2026 it is December 2025, as "last
 * Saturday" asked on a Saturday is a week back. Asked in any other month it
 * is the same month a bare "in December" names (`yearFor`); the two differ
 * only inside that month, where "in December" is the one we are in. "This
 * March" is this calendar year's; "next March" the first March after the
 * month we are in. "October last year", "March of this year" and "June next
 * year" name the year outright. "may" asks a capital, as everywhere; "the
 * last March" is the last of something else, and "last December's trip" names
 * a thing. Stretched as a month is; one wholly still to come is exact.
 */
function relativeMonth(text: string, today: string): TimeAsk | null {
  const [ty, tm] = today.split("-").map(Number) as [number, number];
  const ofYear = new RegExp(`\\b(${MONTH_ALT})\\b\\.?,?\\s+(?:of\\s+)?(last|this|next)\\s+year\\b${NOT_POSSESSIVE}`, "i").exec(text);
  const lead = new RegExp(`${NOT_OF_SOMETHING}\\b(last|this|next)\\s+(${MONTH_ALT})\\b(?!\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?\\b)${NOT_POSSESSIVE}`, "i").exec(text);
  const m = ofYear !== null && (lead === null || ofYear.index <= lead.index) ? ofYear : lead;
  if (m === null) return null;
  const name = (m === ofYear ? m[1] : m[2]) as string;
  const word = ((m === ofYear ? m[2] : m[1]) as string).toLowerCase();
  const month = monthOf(name);
  if (month === null || (name.toLowerCase() === "may" && !/\bMay\b/.test(m[0]))) return null;
  const year =
    m === ofYear
      ? word === "last" ? ty - 1 : word === "next" ? ty + 1 : ty
      : word === "last" ? (month < tm ? ty : ty - 1) : word === "next" ? (month > tm ? ty : ty + 1) : ty;
  const days = partDays(year, month, undefined);
  // A month wholly still to come is exact, as "next month" is: nothing is learned in it yet.
  return ask(m[0], days, days.from > today ? 0 : FUZZY_STRETCH_DAYS, without(text, m[0]));
}

/**
 * A YEAR THE QUESTION NAMES (2026-12-31): "last year" (the calendar year
 * before this one), "this year" (`yearAsked`), "next year", "earlier this
 * year" (January 1 to today), "later this year" and "the rest of this year"
 * (today to December 31); rolling, as "the past month" is, "the past year",
 * "in the last year", "the past two years" (back from today) and "the next
 * year", "the coming year" (ahead from today); and a year written out: "in
 * 2026", "during 2026", "back in 2025", "the year 2026", "from 2026 on",
 * "since 2025", or the whole question ("2026"). EXACT: a
 * year is a line people hold to, and a stretch would put New Year's Day in
 * "last year".
 *
 * A four-digit number is a year only where it reads as one: 19xx or 20xx, at
 * most `YEAR_RANGE_AHEAD` past this year, after one of `YEAR_LEAD`'s words
 * (or alone), never a price ("$2026"), a number with a unit after it ("in
 * 2000 words", `QUANTITY_AFTER`), part of a longer number, id, date or time
 * ("#2026", "12/2026", "2026-27", "2026.1"), the start of a span of numbers
 * ("from 2000 to 3500"), an amount after a word of quantity ("cut it by
 * 2000"), or a count of what follows ("in 2000 characters"). "The 2026
 * budget", "2026's budget" and "last year's taxes" open no window: each names
 * a thing, and what was said about it since is part of the answer. Nor does
 * "the last year of school".
 */
function yearAsk(text: string, today: string, whole = text): TimeAsk | null {
  const ty = Number(today.slice(0, 4));
  // Rolling: back from today, or ahead of it.
  const pastYears = new RegExp(`\\b(?:the\\s+)?(?:past|last)\\s+(${NUMBER_ALT})(?:\\s+of)?\\s+years\\b`, "i").exec(text);
  if (pastYears !== null) {
    const n = Math.max(1, numberOf(pastYears[1] as string) ?? 2);
    return ask(pastYears[0], { from: monthsBack(today, 12 * n), to: today }, 0, without(text, pastYears[0]));
  }
  const pastYear = /\b(?:(?:in|over|within|during|for)\s+)?the\s+(?:past|last)\s+year\b(?!\s+of\b)(?!['’]s\b)|\bpast\s+year\b(?!\s+of\b)(?!['’]s\b)/i.exec(text);
  if (pastYear !== null) return ask(pastYear[0], { from: monthsBack(today, 12), to: today }, 0, without(text, pastYear[0]));
  const comingYear = /\b(?:in|over|within|during|for)\s+the\s+(?:next|coming)\s+year\b(?!\s+of\b)|\bthe\s+(?:next|coming)\s+year\b(?!\s+of\b)/i.exec(text);
  if (comingYear !== null) return ask(comingYear[0], { from: today, to: monthsBack(today, -12) }, 0, without(text, comingYear[0]));
  // Part of this year, by today.
  const earlier = /\b(?:earlier|so far)\s+this\s+year\b|\bthis\s+year\s+so\s+far\b/i.exec(text);
  if (earlier !== null) return ask(earlier[0], { from: yearDays(ty).from, to: today }, 0, without(text, earlier[0]));
  const later = /\blater\s+this\s+year\b|\bthe\s+rest\s+of\s+(?:this|the)\s+year\b/i.exec(text);
  if (later !== null) return ask(later[0], { from: today, to: yearDays(ty).to }, 0, without(text, later[0]));
  // The calendar years.
  // Not a possessive ("last year's taxes" names a thing, and what was said about it since is the answer), nor the
  // last year of something ("my last year at the mill", "the last year of school").
  // Whichever comes first in the question, so a list reads on from it ("this year and last year").
  const named = [
    { m: new RegExp(`${NOT_OF_SOMETHING}\\blast year\\b${NOT_POSSESSIVE}`, "i").exec(text), cue: "last year", days: (): DayWindow => yearDays(ty - 1) },
    { m: new RegExp(`\\bthis year\\b${NOT_POSSESSIVE}`, "i").exec(text), cue: "this year", days: (): DayWindow => yearAsked(ty, whole, today) },
    { m: new RegExp(`${NOT_OF_SOMETHING}\\bnext year\\b${NOT_POSSESSIVE}`, "i").exec(text), cue: "next year", days: (): DayWindow => yearDays(ty + 1) },
  ]
    .filter((n) => n.m !== null)
    .sort((a, b) => (a.m as RegExpExecArray).index - (b.m as RegExpExecArray).index)[0];
  if (named !== undefined) return ask(named.cue, named.days(), 0, without(text, named.cue));
  // A year written out.
  const re = /\b((?:19|20)\d{2})\b(?![-/:.,]\d)/g;
  for (let m = re.exec(text); m !== null; m = re.exec(text)) {
    const y = Number(m[1]);
    if (y > ty + YEAR_RANGE_AHEAD) continue;
    const before = text.slice(0, m.index);
    const after = text.slice(m.index + m[0].length);
    // Part of a price, an id, a longer number, a date or a time.
    if (/[$£€#\d.,/:_-]$/.test(before) || QUANTITY_AFTER.test(after)) continue;
    // A possessive names a thing ("2026's budget"); a noun right after it counts something ("in 2000 characters",
    // "from 2000 customers"). A year ends where the text does, before punctuation, or before a word that goes on
    // with the question, as a range's year end does (`coarseRange`).
    if (/^['’]s\b/i.test(after)) continue;
    // "From 2026 on", "from 2026 onwards": since 2026. Any other "from <year>" names a thing.
    const onward = /^\s+(?:on|onwards?)\b(?!\s+(?:the|a|an|my|our|your|his|her|their)\b)/i.exec(after);
    const fromWord = /\bfrom\s+$/i.exec(before);
    if (fromWord !== null && onward !== null && y >= YEAR_FIRST) {
      const found = text.slice(fromWord.index, m.index + m[0].length + onward[0].length);
      const from = yearDays(y).from;
      if (from <= today) return ask(found.replace(/\s+/g, " "), { from, to: today }, 0, without(text, found));
    }
    if (!/^\s*(?:$|[^\w\s])/.test(after) && !RANGE_GOES_ON.test(after)) continue;
    // The whole question is the year.
    if (/^\W*$/.test(before) && /^\W*$/.test(after)) {
      if (y < BARE_YEAR_FIRST) continue;
      return ask(m[0], yearAsked(y, whole, today), 0, "", { guessed: true });
    }
    if (y < YEAR_FIRST) continue;
    // The first of a span of numbers the range reader did not take ("from 2000 to 3500").
    if (/^\s*(?:(?:to|through|thru|till|until)\s+|[-–—]\s*)[$£€]?\d/i.test(after)) continue;
    const bound = YEAR_LEAD_BOUND.exec(before);
    if (bound !== null) {
      const word = bound[0].trim().toLowerCase().replace(/\s+the$/, "");
      if (throughVerb(word, before.slice(0, bound.index))) continue;
      // "Cut it by 2000" is an amount, and "said by 2020"? No one is named 2020: only the amount is refused.
      if (word === "by" && FRACTION_BEFORE.test(before)) continue;
      if (COUNTING_BEFORE.test(before.slice(0, bound.index))) continue;
      const days = yearDays(y);
      return dated(text, m[0], days.from, days.to, 0, today);
    }
    const lead = YEAR_LEAD.exec(before);
    if (lead === null) continue;
    const found = `${lead[0]}${m[0]}`;
    return ask(found.replace(/\s+/g, " "), yearAsked(y, whole, today), 0, without(text, found), { guessed: true });
  }
  return null;
}

/** Words that start a clause without saying anything: "so", "and then", "ok". */
const CLAUSE_FILLER = new Set(["and", "so", "then", "but", "well", "ok", "okay", "hey", "also", "now", "oh", "um", "please"]);
/** A clause that asks: a question word in it, or a verb of asking at its start. */
const ASKING_CLAUSE = /\b(?:what|whats|when|where|who|whom|whose|why|how|which)\b|^\s*(?:(?:and|so|then|but|ok|okay|now|please)\s+)*(?:did|do|does|is|are|am|was|were|can|could|will|would|should|have|has|had|tell|show|list|remind|give|find|name|recall|summari[sz]e|describe)\b/i;

/**
 * IS THE TIME IN A STATEMENT BEFORE THE QUESTION (review of #1216)? "Moved to
 * the coast in 2019, what's my address now" and "I started in 2021; who is my
 * manager" state when something happened and then ask about now: a window on
 * 2019 returned only the old address. A year, or a month or year named from
 * today, counts only in the clause that asks. So: none when a later clause
 * asks, and the time's own clause neither asks nor is the time alone ("In
 * 2026, what did we plant" and "last year, where did we go" are the question's
 * own time). Clauses end at a comma, a semicolon, a colon, a full stop, "?",
 * "!" or a dash.
 */
function inLeadIn(text: string, cue: string): boolean {
  const at = text.toLowerCase().indexOf(cue.toLowerCase());
  if (at < 0) return false;
  const edge = /[,;:.!?]+(?:\s+|$)|\s+[-–—]\s+/g;
  let start = 0;
  let end = text.length;
  for (let m = edge.exec(text); m !== null; m = edge.exec(text)) {
    if (m.index + m[0].length <= at) start = m.index + m[0].length;
    else if (m.index >= at + cue.length) {
      end = m.index;
      break;
    }
  }
  const later = text.slice(end).replace(/^[,;:.!?\s–—-]+/, "");
  if (later.length === 0 || !later.split(/[,;:.!?]+\s+|\s+[-–—]\s+/).some((c) => ASKING_CLAUSE.test(c.replace(/['’]/g, "")))) return false;
  const own = text.slice(start, end);
  if (ASKING_CLAUSE.test(own.replace(/['’]/g, ""))) return false;
  const others = `${own.slice(0, at - start)} ${own.slice(at - start + cue.length)}`
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 0 && !CLAUSE_FILLER.has(w));
  return others.length > 0;
}

/**
 * `readTimeAsk` for one time: the first the readers below find. `whole`: the
 * question `text` is a piece of (a list's next item), for the one reading that
 * turns on the question's tense (`yearAsked`).
 */
function readOne(text: string, clock: { now: number; zone: string }, whole = text): TimeAsk | null {
  const today = localDate(clock.now, clock.zone);
  const lower = text.toLowerCase().replace(/[’]/g, "'");

  // ── an event anchor: "around the cut-over", "during the release" ─────────
  // An article is asked for ("around THE cut-over"): "questions around pricing"
  // is about pricing, not a time.
  const event = /\b(around|during|at the time of)\s+((?:the|our|that|my)\s+(?!\d)[^?.!,;:]+)/i.exec(text);
  if (event !== null) {
    const words = (event[2] ?? "").trim().split(/\s+/);
    // The whole phrase, to its first question word or the end; the anchor's
    // search words are its first six (DB4: a date past the sixth word was lost,
    // "during the long quarterly budget review meeting on April 30" searched
    // the meeting and dropped April 30).
    const whole: string[] = [];
    for (const w of words) {
      if (PHRASE_STOP.has(w.toLowerCase())) break;
      whole.push(w);
    }
    const kept = whole.slice(0, 6);
    // "Our chats about the move": the topic is what the anchor searches, not "chats" (P1).
    const phrase = kept
      .join(" ")
      .replace(/^(the|a|an|our|my|that|this)\s+/i, "")
      .replace(TALK_ABOUT, "")
      .trim();
    if (phrase.length >= 2 && !NOT_EVENTS.has(phrase.toLowerCase()) && !noTopic(phrase) && monthOf(phrase) === null && !/^(today|yesterday|last|this|next|early|mid|late)\b/i.test(phrase)) {
      // A STATED DATE IS NOT THE EVENT'S NAME (HR2, OM10's P-D): "during the
      // review on 11-08" asks about 11-08; read as an event it searched
      // "review on 11-08" and took the date of whatever matched ("the workshop
      // on December 15, 2027" became 2031-11-29). A number in the phrase is a
      // date the person stated: the question reads as if the anchor word were
      // not there, and the event's words stay searched. Only the phrase's own
      // time (review of #987): a date after "on", "from" or "by", or one that
      // ends the phrase ("the workshop on December 15, 2027", "the financial
      // crisis by Oct 15, 2034"). A date the phrase names as a thing
      // stays the event's: "during the review of the 12-02 handoff" searches the
      // review. Never a date read from outside the phrase ("yesterday during
      // the Q3 review"), nor a clock ("during the meeting at 3 PM"). A phrase
      // with no number ("during the move", "during the March retreat") is an
      // event, as before.
      if (whole.some((w) => /\d/.test(w))) {
        const lead = event[1] as string;
        const stripped = `${text.slice(0, event.index)}${text.slice(event.index + lead.length)}`;
        const stated = readOne(stripped, clock);
        const at = stated === null ? -1 : stripped.toLowerCase().indexOf(stated.cue.toLowerCase(), event.index);
        const own =
          stated !== null &&
          at >= event.index &&
          at < event.index + event[0].length - lead.length &&
          (/^(?:on|from|by)\b/i.test(stated.cue) ||
            /\b(?:on|from|by)\s+(?:the\s+)?$/i.test(stripped.slice(event.index, at)) ||
            /^\s*(?:[?.!,;:]|$)/.test(stripped.slice(at + stated.cue.length)));
        if (own && stated !== null && stated.anchor === null && stated.said !== null && stated.clock === null && stated.bareClock !== true) return stated;
      }
      const said = `${event[1] as string} ${kept.join(" ")}`;
      // "Our chats about the move": the topic stays in the searched words too, so
      // the anchor's days rank the move's memories, not every one near it (P1).
      const talk = /^(?:the|a|an|our|my|that|this)\s+/i.test(kept.join(" ")) && TALK_ABOUT.test(kept.join(" ").replace(/^(?:the|a|an|our|my|that|this)\s+/i, ""));
      const rest = talk ? without(text, said.trim().slice(0, said.trim().length - phrase.length).trim()) : without(text, said.trim());
      return ask(said.trim(), null, FUZZY_STRETCH_DAYS, rest, { anchor: { kind: "event", phrase } });
    }
  }

  // ── the last session ─────────────────────────────────────────────────────
  const plain = ` ${lower.replace(/'/g, "").replace(/[^a-z0-9]+/g, " ").trim()} `;
  const session = SESSION_PHRASES.find((p) => plain.includes(` ${p} `));
  if (session !== undefined) {
    return ask(session, null, 0, removeWords(text, session), { anchor: { kind: "session" } });
  }

  // ── a range of days: before any one date, which would read one end alone ──
  const range = rangeAsk(text, today);
  if (range !== null) return range;

  // ── explicit dates ───────────────────────────────────────────────────────
  const iso = /\b(\d{4})-(\d{2})(?:-(\d{2}))?\b/.exec(text);
  if (iso !== null) {
    const found = iso[0];
    const parsed = parseCalendarDate(found);
    if (parsed !== null) {
      return dated(text, found, parsed.first, parsed.last, parsed.precision === "day" ? 0 : FUZZY_STRETCH_DAYS, today);
    }
  }
  // Month first, as a US writer puts it; a year after it is the year meant.
  // An amount is passed over ("7-8 hours", "cut it by 1/2").
  const short = firstShortDate(text);
  if (short !== null) {
    const m = Number(short[1]);
    const d = Number(short[2]);
    const y = short[3] !== undefined ? Number(short[3]) : m >= 1 && m <= 12 ? yearFor(m, today) : 0;
    const day = m >= 1 && m <= 12 ? `${String(y).padStart(4, "0")}-${pad(m)}-${pad(d)}` : null;
    if (day !== null && parseCalendarDate(day)?.precision === "day") {
      return dated(text, short[0], day, day, 0, today, { yearless: short[3] === undefined });
    }
  }
  const named = new RegExp(
    `\\b(${MONTH_ALT})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4})\\b)?|\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_ALT})\\b(?:,?\\s+(\\d{4})\\b)?`,
    "i",
  ).exec(text);
  if (named !== null) {
    const month = monthOf((named[1] ?? named[5]) as string);
    const d = Number(named[2] ?? named[4]);
    const year = named[3] ?? named[6];
    if (month !== null) {
      const day = `${String(year !== undefined ? Number(year) : yearFor(month, today)).padStart(4, "0")}-${pad(month)}-${pad(d)}`;
      if (parseCalendarDate(day)?.precision === "day") {
        return dated(text, named[0], day, day, 0, today, { yearless: year === undefined });
      }
    }
  }

  // ── months ───────────────────────────────────────────────────────────────
  const [ty, tm] = today.split("-").map(Number) as [number, number];
  // A rolling stretch back from today, as "the past week" is: "in the last
  // month" asked 05-30 means 04-30..05-30, not April, which hid what happened
  // in May (2026-10-16). Plain "last month" stays the calendar month.
  const pastMonths = new RegExp(`\\b(?:the\\s+)?(?:past|last)\\s+(${NUMBER_ALT})(?:\\s+of)?\\s+months?\\b`, "i").exec(text);
  if (pastMonths !== null) {
    const n = Math.max(1, numberOf(pastMonths[1] as string) ?? 3);
    return ask(pastMonths[0], { from: monthsBack(today, n), to: today }, 0, without(text, pastMonths[0]));
  }
  const pastMonth = /\b(?:in|over|within|during|for)\s+the\s+(?:past|last)\s+month\b(?!\s+of\b)|\b(?:the\s+)?past\s+month\b(?!\s+of\b)/i.exec(text);
  if (pastMonth !== null) {
    return ask(pastMonth[0], { from: monthsBack(today, 1), to: today }, 0, without(text, pastMonth[0]));
  }
  if (/\blast month\b/i.test(text)) {
    const y = tm === 1 ? ty - 1 : ty;
    const m = tm === 1 ? 12 : tm - 1;
    return ask("last month", { from: `${String(y)}-${pad(m)}-01`, to: lastDayOf(y, m) }, FUZZY_STRETCH_DAYS, without(text, "last month"));
  }
  if (/\bthis month\b/i.test(text)) {
    return ask("this month", { from: `${String(ty)}-${pad(tm)}-01`, to: today }, FUZZY_STRETCH_DAYS, without(text, "this month"));
  }
  // ── ahead: a window still to come is exact (the header's **ahead**) ──────
  // The rolling month ahead, as "the past month" is behind.
  const comingMonth = /\b(?:in|over|within|during|for)\s+the\s+(?:next|coming)\s+month\b(?!\s+of\b)|\bthe\s+(?:next|coming)\s+month\b(?!\s+of\b)/i.exec(text);
  if (comingMonth !== null) {
    return ask(comingMonth[0], { from: today, to: monthsBack(today, -1) }, 0, without(text, comingMonth[0]));
  }
  if (/(?<!\bthe\s)\bnext month\b/i.test(text)) {
    const y = tm === 12 ? ty + 1 : ty;
    const m = tm === 12 ? 1 : tm + 1;
    return ask("next month", { from: `${String(y)}-${pad(m)}-01`, to: lastDayOf(y, m) }, 0, without(text, "next month"));
  }
  // A MONTH NAMED FROM TODAY (2026-12-31): "last December", "this March",
  // "next March", and a month of a year named so ("October last year", "March
  // of this year"). Read before a month under a bound word or after "in", which
  // would take `yearFor`'s year; a bound word in front bounds it afterwards, as
  // it bounds "last week" (`readTimeAsk`). Stretched as a month is.
  const rel = relativeMonth(text, today);
  if (rel !== null && !inLeadIn(text, rel.cue)) return rel;
  // A MONTH UNDER A BOUND WORD (P1, 2026-12-10; TW1's live read): "through
  // March 2027", "until September", "before early May", "after June", as a
  // date under one (`dated`): "through", "until", "till", "by", "up to", "as
  // of" every day through the month's last (or its part's), "before" every day
  // before its first, "after" every day after its last, "since" its first day
  // to today. Exact, but "since" keeps the stretch "since September" had. With
  // no year: "since", "after", "before" and "as of" take the one that has
  // begun (`yearFor`: "before May" asked in December is this year's May);
  // "through", "until" and "by" the one whose end is nearest today, as a date
  // under them does ("through March" asked in December is the coming one). "Walk me through September" is the month
  // (`THROUGH_VERB`), and a possessive names a thing ("by June's wedding").
  const monthBound = new RegExp(`\\b(${BOUND_ALT})\\s+(?:(${PART_ALT})[\\s-]+)?(${MONTH_ALT})\\b\\.?(?:,?\\s+(\\d{4})\\b)?(?!['’]s\\b)`, "i").exec(text);
  if (monthBound !== null) {
    const word = (monthBound[1] as string).toLowerCase().replace(/\s+/g, " ");
    const name = monthBound[3] as string;
    const month = monthOf(name);
    const mayOk = name.toLowerCase() !== "may" || /\bMay\b/.test(monthBound[0]);
    // A bare month name that a verb follows is a person (review of #985): "what
    // did Jan say after April left", "before May arrived". A month with a part
    // or a year is a time whatever follows.
    const bare = monthBound[2] === undefined && monthBound[4] === undefined;
    // And "by" after a past participle names who did it (fix round of #985):
    // "what was said by April about the budget", "what was sent by Jan".
    const agent = bare && word === "by" && PASSIVE_BEFORE.test(text.slice(0, monthBound.index));
    const named = agent || (bare && !MONTH_ENDS.test(text.slice(monthBound.index + monthBound[0].length)));
    // "As of <month>" is every day through it, as "as of" a date is (TW1): the
    // state then, which what came before set. Kept so after the HaluMem review
    // of #985 weighed it against LoCoMo (NOTES, "P1"): the 3 boundary questions
    // it puts at risk break by the reader taking an earlier profile memory for
    // an answer, which the window cannot fix without dropping what "as of" asks.
    if (month !== null && mayOk && !named && !throughVerb(word, text.slice(0, monthBound.index))) {
      const part = monthBound[2] === undefined ? undefined : partOf(monthBound[2]);
      const yearText = monthBound[4];
      const begun = word === "since" || word === "after" || word === "as of" || word === "as at" || word === "before" || word === "prior to";
      const pick = (): number => {
        if (yearText !== undefined) return Number(yearText);
        // Asked about the past ("what did we ship by early June"), the one that has begun (review of #985).
        if (begun || pastAsk(text)) return yearFor(month, today);
        // The year whose last day of it is nearest today: "through March" asked in December is the coming one.
        return Number(nearestYear(partDays(ty, month, part).to, today).slice(0, 4));
      };
      const days = partDays(pick(), month, part);
      const said: DayWindow =
        word === "since"
          ? { from: days.from, to: today }
          : word === "before" || word === "prior to"
            ? { from: OPEN_START, to: addDays(days.from, -1) }
            : word === "after"
              ? { from: addDays(days.to, 1), to: OPEN_END }
              : { from: OPEN_START, to: days.to };
      if (said.from <= said.to) {
        const phrase = monthBound[0].trim();
        return ask(phrase, said, word === "since" ? FUZZY_STRETCH_DAYS : 0, without(text, phrase));
      }
    }
  }
  const part = new RegExp(`\\b(${PART_ALT})[\\s-]+(${MONTH_ALT})\\b`, "i").exec(text);
  if (part !== null) {
    const month = monthOf(part[2] as string);
    if (month !== null) {
      const said = partDays(forwardMonthYear(month, text, today), month, partOf(part[1] as string));
      return ask(part[0], said, FUZZY_STRETCH_DAYS, without(text, part[0]));
    }
  }
  const inMonth = new RegExp(`\\b(in|during|since|through|throughout|over)\\s+(${MONTH_ALT})\\b(?:\\s+(\\d{4}))?|\\b(${MONTH_ALT})\\s+(\\d{4})\\b`, "i").exec(text);
  if (inMonth !== null) {
    const name = (inMonth[2] ?? inMonth[4]) as string;
    const month = monthOf(name);
    // "may" as a month only with a year or "in May": "in may" is still ambiguous ("in may be"), so a capital is asked for.
    const mayOk = name.toLowerCase() !== "may" || /\bMay\b/.test(inMonth[0]);
    if (month !== null && mayOk) {
      const yearText = inMonth[3] ?? inMonth[5];
      const isSince = (inMonth[1] ?? "").toLowerCase() === "since";
      // Asked forward, the coming month when it is nearer (P4(i)); "since" keeps the one begun.
      const y = yearText !== undefined ? Number(yearText) : isSince ? yearFor(month, today) : forwardMonthYear(month, text, today);
      const first = `${String(y)}-${pad(month)}-01`;
      const found = inMonth[1] !== undefined ? inMonth[0].slice(inMonth[1].length).trim() : inMonth[0];
      return ask(
        inMonth[0].trim(),
        isSince ? { from: first, to: today } : { from: first, to: lastDayOf(y, month) },
        FUZZY_STRETCH_DAYS,
        without(text, found),
      );
    }
  }

  // ── weeks ────────────────────────────────────────────────────────────────
  if (/\blast week\b/i.test(text)) {
    const monday = addDays(mondayOf(today), -7);
    return ask("last week", { from: monday, to: addDays(monday, 6) }, FUZZY_STRETCH_DAYS, without(text, "last week"));
  }
  if (/\bthis week\b/i.test(text)) {
    return ask("this week", { from: mondayOf(today), to: today }, FUZZY_STRETCH_DAYS, without(text, "this week"));
  }
  // ── ahead ──
  // The week ahead, rolling: today and the seven days after it ("this coming
  // week" asked on a Sunday is Monday to Sunday, and today besides).
  const comingWeek = /\b(?:(?:this|the)\s+coming\s+week|the\s+week\s+ahead|the\s+next\s+(?:week|7 days|seven days))\b/i.exec(text);
  if (comingWeek !== null) {
    return ask(comingWeek[0], { from: today, to: addDays(today, 7) }, 0, without(text, comingWeek[0]));
  }
  if (/(?<!\bthe\s)\bnext week\b/i.test(text)) {
    const monday = addDays(mondayOf(today), 7);
    return ask("next week", { from: monday, to: addDays(monday, 6) }, 0, without(text, "next week"));
  }
  if (/\bthis weekend\b/i.test(text)) {
    const saturday = addDays(mondayOf(today), 5);
    return ask("this weekend", { from: saturday, to: addDays(saturday, 1) }, 0, without(text, "this weekend"));
  }
  const pastWeek = /\b(the\s+)?(past|last)\s+(7 days|seven days|week)\b/i.exec(text);
  if (pastWeek !== null) {
    return ask(pastWeek[0], { from: addDays(today, -6), to: today }, 0, without(text, pastWeek[0]));
  }
  const weeksAgo = new RegExp(`\\b${RANGE_FROM}(${NUMBER_ALT})\\s+weeks?\\s+ago\\b`, "i").exec(text);
  if (weeksAgo !== null) {
    const n = numberOf(weeksAgo[2] as string) ?? 1;
    // "2-3 weeks ago": from the Monday of the further week to the Sunday of the nearer.
    const near = weeksAgo[1] === undefined ? n : Math.min(n, numberOf(weeksAgo[1]) ?? n);
    const far = weeksAgo[1] === undefined ? n : Math.max(n, numberOf(weeksAgo[1]) ?? n);
    const monday = addDays(mondayOf(today), -7 * far);
    return ask(weeksAgo[0], { from: monday, to: addDays(mondayOf(today), -7 * near + 6) }, FUZZY_STRETCH_DAYS, without(text, weeksAgo[0]));
  }
  const fewWeeks = /\b(the\s+)?(past|last)\s+(few|couple of|two|three)\s+weeks\b/i.exec(text);
  if (fewWeeks !== null) {
    const n = numberOf(fewWeeks[3] as string) ?? 3;
    return ask(fewWeeks[0], { from: addDays(today, -7 * n + 1), to: today }, 0, without(text, fewWeeks[0]));
  }

  // ── days ─────────────────────────────────────────────────────────────────
  // "Last Saturday": the most recent one before today — a week back when
  // today is a Saturday — and exact, as a named day is; a word in front bounds
  // it as it bounds a date ("since last Saturday"). Not "the last Saturday",
  // which is the last of something else ("of June") (2026-10-09).
  const weekday = new RegExp(`(?<!\\bthe\\s)\\b(?:last|this past)\\s+(${WEEKDAY_NAMES.join("|")})\\b(?:['’]s\\b)?`, "i").exec(text);
  if (weekday !== null) {
    const day = lastWeekday(today, WEEKDAY_NAMES.indexOf((weekday[1] as string).toLowerCase() as (typeof WEEKDAY_NAMES)[number]));
    return dated(text, weekday[0], day, day, 0, today, { cue: weekday[0].replace(/['’]s$/i, "") });
  }
  // Before "yesterday" is read on its own (review of #323).
  const dayBefore = /\bthe day before yesterday\b/i.exec(text);
  if (dayBefore !== null) {
    const day = addDays(today, -2);
    return ask(dayBefore[0], { from: day, to: day }, 0, without(text, dayBefore[0]));
  }
  const daysAgo = new RegExp(`\\b${RANGE_FROM}(${NUMBER_ALT})\\s+days?\\s+ago\\b`, "i").exec(text);
  if (daysAgo !== null) {
    const word = (daysAgo[2] as string).toLowerCase();
    if (word === "few" || word === "a few" || word === "couple" || word === "a couple" || word === "a couple of") {
      return ask(daysAgo[0], { from: addDays(today, -5), to: addDays(today, -2) }, NEAR_STRETCH_DAYS, without(text, daysAgo[0]));
    }
    const n = numberOf(word) ?? 1;
    // "3-4 days ago": every day from the further to the nearer.
    const near = daysAgo[1] === undefined ? n : Math.min(n, numberOf(daysAgo[1]) ?? n);
    const far = daysAgo[1] === undefined ? n : Math.max(n, numberOf(daysAgo[1]) ?? n);
    return ask(daysAgo[0], { from: addDays(today, -far), to: addDays(today, -near) }, NEAR_STRETCH_DAYS, without(text, daysAgo[0]));
  }
  if (/\bthe other day\b/i.test(text)) {
    return ask("the other day", { from: addDays(today, -5), to: addDays(today, -2) }, NEAR_STRETCH_DAYS, without(text, "the other day"));
  }
  const pastDays = new RegExp(`\\b(the\\s+)?(past|last)\\s+(${NUMBER_ALT})\\s+days\\b`, "i").exec(text);
  if (pastDays !== null) {
    const n = Math.max(1, numberOf(pastDays[3] as string) ?? 3);
    return ask(pastDays[0], { from: addDays(today, -(n - 1)), to: today }, 0, without(text, pastDays[0]));
  }
  // ── ahead ──
  // "The next 3 days": today and the three after it.
  const nextDays = new RegExp(`\\b(the\\s+)?(next|coming)\\s+(${NUMBER_ALT})\\s+days\\b`, "i").exec(text);
  if (nextDays !== null) {
    const n = Math.max(1, numberOf(nextDays[3] as string) ?? 3);
    return ask(nextDays[0], { from: today, to: addDays(today, n) }, 0, without(text, nextDays[0]));
  }
  // Before "tomorrow" is read on its own, as "the day before yesterday" is.
  const dayAfter = /\bthe day after tomorrow\b/i.exec(text);
  if (dayAfter !== null) {
    const day = addDays(today, 2);
    return ask(dayAfter[0], { from: day, to: day }, 0, without(text, dayAfter[0]));
  }
  // "Tomorrow morning" is the day, its part taken out with it: a plan has its
  // day, and nothing is learned at a clock time still to come.
  const tomorrow = /\btomorrow(?:['’]s)?(?:\s+(?:morning|afternoon|evening|night)\b)?/i.exec(text);
  if (tomorrow !== null) {
    const day = addDays(today, 1);
    return ask("tomorrow", { from: day, to: day }, 0, without(text, tomorrow[0]));
  }
  // ── years (2026-12-31) ───────────────────────────────────────────────────
  // After every narrower reader above, so "last week" or "December 2026" in
  // the same question is the time; a named day or a clock with a day
  // ("yesterday", "this morning") still wins too.
  // Not beside a soft word ("recently, in 2026", "lately this year"): that stays the soft week it was (review of
  // #1216). Not in a statement before the question (`inLeadIn`).
  const year = SOFT_WORDS.test(text) ? null : yearAsk(text, today, whole);
  if (year !== null && !inLeadIn(text, year.cue)) {
    const day = readRecencyAsk(text, clock);
    if (day === null || day.window === null || day.cue === "a clock time") return year;
  }
  // SOFT words (2026-10-20, from the benchmark loss read; helps real recall
  // too; lightly held, revisit): "lately" is how a person talks, not a
  // cutoff. The window is still read (the past week) and marked `soft`; the
  // caller ranks what is inside it first instead of filtering, except when the
  // question is only time ("what happened lately?"), where the window is the
  // question. Read after every explicit window, so "recently, in September"
  // still means September.
  const soft = SOFT_WORDS.exec(text);
  if (soft !== null) {
    return ask(soft[0], { from: addDays(today, -6), to: today }, 0, without(text, soft[0]), { soft: true });
  }

  // ── a named day or a clock: `recency-ask.ts`'s reading ───────────────────
  const recency = readRecencyAsk(text, clock);
  if (recency !== null && recency.window !== null) {
    const from = recency.window.from.slice(0, 10);
    const to = recency.window.to.slice(0, 10);
    const cue = recency.cue;
    // A BARE CLOCK TIME names no day (P1, 2026-12-10, the BEAM loss read): "what
    // did I say at 3 PM?" in a chat most often means today, and is read so, but
    // marked `bareClock`: when today holds nothing then, the caller widens to
    // every day and says so (`mcp/facts.ts`), rather than cutting every other
    // day's evening ("what did I decide after 9 PM?"). Its words stay in the
    // question. A clock with a day ("yesterday at 3pm") is that day.
    if (cue === "a clock time") {
      return ask(cue, { from, to }, 0, text, { clock: { from: recency.window.from, to: recency.window.to }, bareClock: true });
    }
    const rest = removeWords(text, cue);
    // A whole day is a day; a part of one (a morning, a clock time) filters by the clock too.
    const whole = recency.window.from.endsWith("00:00") && recency.window.to.endsWith("23:59");
    return ask(cue, { from, to }, 0, rest, whole ? {} : { clock: { from: recency.window.from, to: recency.window.to } });
  }
  return null;
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Take a phrase matched on plain words out of the original text, as words. */
function removeWords(text: string, phrase: string): string {
  const pattern = phrase
    .split(" ")
    .map((w) => escape(w).split("").join("['’]?"))
    .join("[^a-z0-9]+");
  const re = new RegExp(`\\b${pattern}\\b`, "i");
  const m = re.exec(text);
  return m === null ? text : without(text, m[0]);
}
