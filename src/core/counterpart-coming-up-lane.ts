/**
 * THE BRIEFING NAMES WHAT IS AHEAD (2026-12-22, an experiment, lightly held; `CounterpartOptions.comingUpAhead`,
 * hosted only). A newcomer said "my sister visits on January 14" and later chats' briefings had no word of it under
 * "Coming up" until three days before, then "Coming up: 1".
 *
 * Made at delivery, over the lane the published bundle carries, for the chat's own date and reader: so a plan moved,
 * called off or deleted is gone from the next wake at any store size, and a folder this reader may not be shown is
 * fenced by the read `recall "coming up"` makes (`readCuesAhead`, bounded: `counterpart-coming-up.ts`). First what the
 * lane lists today (due today, overdue), as it was; then the next `COMING_UP_AHEAD.NAMED` within `DAYS`, by the date
 * each is for, under a line that says they are to know, not to raise; then the count of the rest (another project's work
 * among them), with how far off the nearest is when it is past the look-ahead.
 *
 * NAMING IS NOT TELLING: reads only. No fire, no plain beat, no `wake_display`, no use credited, no ledger row.
 * The lane is not composed into the room the bundle was: it adds a few short lines (`NAMED` titles, each cut at
 * `STILL_OPEN_TITLE_CHARS`), and the one door with a hard cap fits its own text (`mcp/chat-wake.ts#fitClaudeAiWake`).
 */
import { bySoonest, isAhead } from "./counterpart-coming-up.js";
import type { Counterpart } from "./counterpart.js";
import type { WakeHere } from "./counterpart-types.js";
import { UNCONFIRMED_WORDS, readCuesAhead } from "./counterpart-wake-shape.js";
import type { Cue } from "./counterpart-wake-shape.js";
import { DATE_SEP, FRAMING, aheadMoreLine, datePrefix, noneAheadLine } from "./self/briefing.js";
import type { AheadCounted } from "./self/briefing.js";
import { withNewer } from "./recall/standing.js";
import { saidLine } from "./said-line.js";
import { STILL_OPEN_TITLE_CHARS } from "./self/index.js";
import { COMING_UP_AHEAD, SELF_TUNABLES } from "./self/tunables.js";
import type { MemoryRow } from "./store/index.js";
import { addDays, daySpan, plainDate, yearOf } from "./time.js";

/**
 * Over the named ones: something to know, not something to raise. What is due today or overdue is above it. "by the date
 * it's for": the wake's header says each item opens with the date it was learned, and these don't.
 */
export const AHEAD_WORDS = "(Ahead, each by the date it's for: good to know, not a reminder. Don't bring it up unless it fits the chat.)";

/** How often, beside the date it comes on: that date says which day of the month or the year. */
function howOften(every: string): string {
  if (every.startsWith("every month")) return "every month";
  return /^every [A-Z][a-z]+ \d+$/.test(every) ? "every year" : every;
}

/** The lane for this reader on `at`, and the ids it names ahead; null (the lane as published) when the store can't be read. */
export function comingUpAt(cp: Counterpart, at: string, here: WakeHere | undefined): { named: ReadonlySet<string>; lane: (listed: readonly string[]) => string[] } | null {
  try {
    // A folder setting that will not read closes every other folder, as it does for the handle (`scopes.ts#foldersOn`).
    const reader: WakeHere = { ...(here ?? {}), exportsFrom: here?.exportsFrom ?? ((): boolean => false) };
    const { cues, rest } = readCuesAhead(cp, at, reader);
    const until = addDays(at, COMING_UP_AHEAD.DAYS);
    const ahead = cues.filter(isAhead).sort(bySoonest(at));
    const far = ahead.filter((c) => (c.due ?? "") > until);
    const later = ahead.filter((c) => (c.due ?? "") <= until);
    // Another project's work is counted, not named, as the shaped wake has it; what is about a person is anyone's.
    const named = later.filter((c) => c.mine).slice(0, COMING_UP_AHEAD.NAMED);
    // Named with what it leaves out said, and a request to keep it from somebody beside it (`said-line.ts`, 2026-12-23).
    const titleOf = (c: Cue): string => {
      const lead = c.title.length <= STILL_OPEN_TITLE_CHARS ? c.title : `${c.title.slice(0, STILL_OPEN_TITLE_CHARS - 1).trimEnd()}…`;
      const row = cp.store.row(c.id);
      return (row === undefined ? lead : saidLine(withNewer(cp.store, c.id, row), { lead }).text) + (c.unconfirmed === true ? UNCONFIRMED_WORDS : "");
    };
    const learnedOn = (row: MemoryRow | undefined): string => row?.learned_on?.slice(0, at.length) ?? "";
    // Due today or past, as the bundle prints one.
    const dueLine = (c: Cue): string =>
      `- ${datePrefix({ statement: "", learnedOn: learnedOn(cp.store.row(c.id)), due: c.due ?? "", year: yearOf(at), ...(c.every === null ? {} : { every: c.every }), ...(c.past ? { duePast: true } : {}) })}${titleOf(c)} [${c.id}]`;
    // Ahead: the day it's for first, the day it was said last.
    const aheadLine = (c: Cue): string => {
      const row = cp.store.row(c.id);
      const learned = learnedOn(row);
      const said = learned === "" ? "" : ` (${row?.said_by === "owner" ? "said" : "noted"} ${plainDate(learned, yearOf(at))})`;
      return `- ${plainDate(c.due ?? "", yearOf(at))}${c.every === null ? "" : `, ${howOften(c.every)}`}${DATE_SEP}${titleOf(c)}${said} [${c.id}]`;
    };
    const today = cues.filter((c) => c.today);
    const lastDay = (c: Cue): string => daySpan(c.due)?.last ?? c.due ?? "";
    const past = cues.filter((c) => c.past).sort((a, b) => lastDay(a).localeCompare(lastDay(b)));
    const lane = (listed: readonly string[]): string[] => {
      // Today's and the overdue as published, less any no longer so; then any the bundle is too old to have.
      const has = (c: Cue): boolean => listed.some((l) => l.includes(`[${c.id}]`));
      const now = [...today, ...past];
      const kept = listed.flatMap((l) => {
        const c = now.find((x) => l.includes(`[${x.id}]`));
        // The bundle doesn't say whose word it was; on its day it is still not the owner's.
        return c === undefined ? [] : [c.unconfirmed === true && !l.includes(UNCONFIRMED_WORDS) ? l.replace(` [${c.id}]`, `${UNCONFIRMED_WORDS} [${c.id}]`) : l];
      });
      const room = Math.max(0, SELF_TUNABLES.COMING_UP_OVERDUE_LISTED - past.filter(has).length);
      const added = [...today.filter((c) => c.mine && !has(c)), ...past.filter((c) => c.mine && !has(c)).slice(0, room)];
      const lines = [...kept, ...added.map((c) => dueLine(c))];
      const late = past.filter((c) => !has(c) && !added.includes(c)).length;
      const more = later.length - named.length + today.filter((c) => !has(c) && !added.includes(c)).length;
      const nearest = far[0]?.due ?? null;
      const when = nearest === null ? "" : plainDate(nearest, yearOf(at));
      const counted: AheadCounted = { late, more, far: far.length, nearest: when, days: COMING_UP_AHEAD.DAYS, rest, whole: !rest && ahead.length <= COMING_UP_AHEAD.LISTED, listed: COMING_UP_AHEAD.LISTED };
      if (lines.length + named.length + late + more === 0 && far.length > 0) return [noneAheadLine(counted)];
      const tail = aheadMoreLine(counted);
      if (lines.length + named.length === 0 && tail === null) return [];
      return [
        FRAMING.horizon,
        ...lines,
        ...(named.length === 0 ? [] : [AHEAD_WORDS, ...named.map((c) => aheadLine(c))]),
        ...(tail === null ? [] : [tail]),
      ];
    };
    return { named: new Set([...named, ...today].map((c) => c.id)), lane };
  } catch {
    return null;
  }
}
