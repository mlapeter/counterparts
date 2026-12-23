/**
 * "COMING UP" NAMES WHAT IS AHEAD (2026-12-22, an experiment, lightly held; `CounterpartOptions.comingUpAhead`,
 * hosted only). A newcomer said "my sister visits on January 14" and later chats' briefings had no word of it under
 * "Coming up" until three days before, then "Coming up: 1".
 *
 * Read at delivery, over the lane the published bundle carries, for the chat's own date and reader: so a plan moved,
 * called off or deleted is gone from the next wake at any store size, and a folder this reader may not be shown is
 * fenced by the read `recall "coming up"` makes (`readCues`). First what the lane lists today (due today, overdue), as
 * it was; then the next `COMING_UP_AHEAD.NAMED` within `DAYS`, under a line that says they are to know, not to raise;
 * then the count of the rest (another project's work among them), with how far off the nearest is when it is past the look-ahead.
 *
 * NAMING IS NOT TELLING: reads only. No fire, no plain beat, no `wake_display`, no use credited, no ledger row.
 * The lane is not composed into the room the bundle was: it adds a few short lines (`NAMED` titles, each cut at
 * `STILL_OPEN_TITLE_CHARS`), and the one door with a hard cap fits its own text (`mcp/chat-wake.ts#fitClaudeAiWake`).
 */
import type { Counterpart } from "./counterpart.js";
import type { WakeHere } from "./counterpart-types.js";
import { UNCONFIRMED_WORDS, readCues } from "./counterpart-wake-shape.js";
import type { Cue } from "./counterpart-wake-shape.js";
import { FRAMING, HANDLE_WORDS, MORE_NOUN, OVERDUE_WORD, datePrefix, noneAheadWords } from "./self/briefing.js";
import { STILL_OPEN_TITLE_CHARS } from "./self/index.js";
import { COMING_UP_AHEAD, SELF_TUNABLES } from "./self/tunables.js";
import { addDays, daySpan, shortDay, shortRange, yearOf } from "./time.js";

/** Over the named ones: something to know, not something to raise. What is due today or overdue is above it. */
export const AHEAD_WORDS = "(Ahead: good to know, not a reminder. Don't bring it up unless it fits the chat.)";

/** What lies past the look-ahead, soonest first. */
export interface Further {
  readonly cues: readonly Cue[];
}

/** By the day it starts; a month before the days in it. */
const bySoonest = (a: Cue, b: Cue): number => (a.due ?? "").localeCompare(b.due ?? "") || (a.id < b.id ? -1 : 1);

/** The cues within the look-ahead from `at` (all that is due or past, too), and those after it. */
export function splitAhead(cues: readonly Cue[], at: string): { within: Cue[]; further?: Further } {
  const until = addDays(at, COMING_UP_AHEAD.DAYS);
  const isFar = (c: Cue): boolean => !c.today && !c.past && c.due !== null && c.due > until;
  const far = cues.filter(isFar).sort(bySoonest);
  return { within: cues.filter((c) => !isFar(c)), ...(far.length === 0 ? {} : { further: { cues: far } }) };
}

/** The lane for this reader on `at`, and the ids it names ahead; null (the lane as published) when the store can't be read. */
export function comingUpAt(cp: Counterpart, at: string, here: WakeHere | undefined): { named: ReadonlySet<string>; lane: (listed: readonly string[]) => string[] } | null {
  try {
    // A folder setting that will not read closes every other folder, as it does for the handle (`scopes.ts#foldersOn`).
    const reader: WakeHere = { ...(here ?? {}), exportsFrom: here?.exportsFrom ?? ((): boolean => false) };
    const { within, further } = splitAhead(readCues(cp, at, reader, { ahead: true }), at);
    const far = further?.cues ?? [];
    const later = within.filter((c) => !c.today && !c.past).sort(bySoonest);
    // Another project's work is counted, not named, as the shaped wake has it; what is about a person is anyone's.
    const named = later.filter((c) => c.mine).slice(0, COMING_UP_AHEAD.NAMED);
    const line = (c: Cue, word: "due" | "for"): string => {
      const learned = cp.store.row(c.id)?.learned_on?.slice(0, at.length) ?? "";
      const date = datePrefix({ statement: "", learnedOn: learned, due: c.due ?? "", year: yearOf(at), ...(c.every === null ? {} : { every: c.every }), ...(c.past ? { duePast: true } : {}) });
      const title = c.title.length <= STILL_OPEN_TITLE_CHARS ? c.title : `${c.title.slice(0, STILL_OPEN_TITLE_CHARS - 1).trimEnd()}…`;
      return `- ${word === "for" ? date.replace("due ", "for ") : date}${title}${c.unconfirmed === true ? UNCONFIRMED_WORDS : ""} [${c.id}]`;
    };
    const today = within.filter((c) => c.today);
    const lastDay = (c: Cue): string => daySpan(c.due)?.last ?? c.due ?? "";
    const past = within.filter((c) => c.past).sort((a, b) => lastDay(a).localeCompare(lastDay(b)));
    const lane = (listed: readonly string[]): string[] => {
      // Today's and the overdue as published, less any no longer so; then any the bundle is too old to have.
      const has = (c: Cue): boolean => listed.some((l) => l.includes(`[${c.id}]`));
      const now = [...today, ...past];
      const kept = listed.filter((l) => now.some((c) => l.includes(`[${c.id}]`)));
      const room = Math.max(0, SELF_TUNABLES.COMING_UP_OVERDUE_LISTED - past.filter(has).length);
      const added = [...today.filter((c) => c.mine && !has(c)), ...past.filter((c) => c.mine && !has(c)).slice(0, room)];
      const lines = [...kept, ...added.map((c) => line(c, "due"))];
      const late = past.filter((c) => !has(c) && !added.includes(c)).length;
      const more = later.length - named.length + today.filter((c) => !has(c) && !added.includes(c)).length;
      const nearest = far[0]?.due ?? null;
      const when = nearest === null ? "" : (shortRange(nearest, yearOf(at)) ?? shortDay(nearest, yearOf(at)));
      if (lines.length + named.length + late + more === 0) {
        return far.length === 0 ? [] : [`${FRAMING.horizon} ${String(far.length)} — ${noneAheadWords(COMING_UP_AHEAD.DAYS, when)}; ${HANDLE_WORDS}`];
      }
      const rest = [
        ...(late === 0 ? [] : [`${String(late)} more ${OVERDUE_WORD}`]),
        ...(more === 0 ? [] : [`${String(more)} more ${MORE_NOUN.horizon}`]),
        ...(far.length === 0 ? [] : [`${String(far.length)}${more === 0 ? " more" : ""} later than ${String(COMING_UP_AHEAD.DAYS)} days, the nearest ${when}`]),
      ];
      return [
        FRAMING.horizon,
        ...lines,
        ...(named.length === 0 ? [] : [AHEAD_WORDS, ...named.map((c) => line(c, "for"))]),
        ...(rest.length === 0 ? [] : [`(${rest.join(", ")}; ${HANDLE_WORDS})`]),
      ];
    };
    return { named: new Set([...named, ...today].map((c) => c.id)), lane };
  } catch {
    return null;
  }
}
