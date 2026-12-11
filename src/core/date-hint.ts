/**
 * A DAY AHEAD THE WRITE NAMES BUT DOES NOT CARRY (2026-12-06, P8 lane P0; the
 * Skeptic's "do it at write time first"). Step 0 found about ten real
 * deadlines held only as a sentence inside another memory: the date was in
 * the words, never in `eventDate`, so it never came back on its day. When a
 * `remember` or a `session_end` entry is stored with no `eventDate` and its
 * title or text names a calendar day still ahead, its result says which —
 * the way `close-hint.ts` lists the open items a write looks like it settles
 * — and the writing model, which still holds the context, decides. Nothing is
 * dated here: the date stays a FIELD the writer fills (the 2026-09-25/26
 * rule); this only points at one it may have meant to fill. No second model,
 * no night pass.
 *
 * **What counts** (`time.ts#daysAheadNamed`): a day's number beside a month
 * or an ISO date, after today, a yearless one within `YEARLESS_AHEAD_DAYS`.
 * Weekday words and "tomorrow" are not read (the existing `reminderHint`
 * still catches "remind me Friday").
 *
 * **When it is said:** the entry landed, sent no `eventDate` (nor cleared
 * one), a revision carried none over, and it is not `done` (a done record
 * naming a day is history). At most `SHOWN` days, earliest first.
 *
 * **Counted** (no DDL: one event name): each entry that was shown one writes
 * `DATE_HINT_SHOWN_EVENT` (ref the entry, payload the days). Whether the
 * writer took it is read later from the entry's own revisions.
 */
import { daysAheadNamed, parseCalendarDate } from "./time.js";
import type { DayAheadNamed } from "./time.js";
import type { Store } from "./store/index.js";

/** Working defaults, held lightly (2026-12-06). Read at use. */
export const DATE_HINT_TUNABLES = {
  /** The switch. Off: no hint, nothing counted. */
  ON: true as boolean,
  /** At most this many days named beside one entry. */
  SHOWN: 2 as number,
};

/** Each entry that was shown a date hint (ref: the entry). */
export const DATE_HINT_SHOWN_EVENT = "write.date-hint.shown";

export interface DateHintEntry {
  readonly title: unknown;
  readonly text: unknown;
  /** The status sent or stored; `done` is never hinted. */
  readonly status: string | null;
}

/** The days ahead an undated entry names, earliest first, at most `SHOWN`. Pure; never throws. */
export function dateHints(entry: DateHintEntry, today: string): DayAheadNamed[] {
  if (!DATE_HINT_TUNABLES.ON || entry.status === "done") return [];
  try {
    const parts = [entry.title, entry.text].filter((p): p is string => typeof p === "string" && p.trim().length > 0);
    const seen = new Set<string>();
    const out: DayAheadNamed[] = [];
    for (const d of parts.flatMap((p) => daysAheadNamed(p, today)).sort((a, b) => (a.day < b.day ? -1 : 1))) {
      if (seen.has(d.day)) continue;
      seen.add(d.day);
      out.push(d);
    }
    return out.slice(0, DATE_HINT_TUNABLES.SHOWN);
  } catch {
    return [];
  }
}

/**
 * A DIFFERENT DAY NAMED, SO NO DATE INHERITED (DB4, 2026-12-11, from the OM22
 * review §4b): a revision that sends no `eventDate` inherits the date of the
 * memory it revises (`counterpart-deposit.ts#carryReminder`, review N7), and a
 * settle carries a pending date to a holder with none
 * (`reconsolidation.ts#reminderCarry`). "The deadline moved to May 10", sent
 * with no date, took the OLD day: a wrong-day reminder fires on the old day
 * and recall prints it as due. This reads the new words for days ahead that
 * lie outside the date it would inherit and that the old memory's words do
 * not already name (a prep-day memory, "due 03-08; prep from 02-22", restated
 * keeps its date). Words that restate the old day keep it too ("still
 * Dec 20", a day quoted or set aside beside it), except "from <old day> to
 * <new day>", which is a move (review of #991). Non-empty: the caller does not inherit, and the writer is
 * pointed at the day (`dateHint`). Nothing is dated from text here either.
 * Off with the hint's switch, so a date is never dropped unsaid. Pure; never throws.
 */
export function namedOtherDays(next: { readonly title: unknown; readonly text: unknown }, prior: { readonly date: string; readonly title: unknown; readonly text: unknown }, today: string): DayAheadNamed[] {
  if (!DATE_HINT_TUNABLES.ON) return [];
  try {
    const range = parseCalendarDate(prior.date);
    if (range === null) return [];
    const days = (parts: unknown[]): DayAheadNamed[] => parts.filter((p): p is string => typeof p === "string").flatMap((p) => daysAheadNamed(p, today));
    const old = new Set(days([prior.title, prior.text]).map((d) => d.day));
    const words = [next.title, next.text].filter((p): p is string => typeof p === "string").join("\n");
    const named = days([next.title, next.text]);
    const inside = (d: DayAheadNamed): boolean => d.day >= range.first && d.day <= range.last;
    const others = named.filter((d) => !inside(d));
    // THE OLD DAY RESTATED HOLDS THE DATE (review of #991): "still Dec 20",
    // a day quoted or set aside beside it. Only "from <old day> to <new day>"
    // moves it. A known limit: words naming only another day, with the old
    // one not restated ("Dentist confirmed. Prep: stop coffee from Dec 18."
    // at a Dec 20 reminder), still lose the date, said in the reply's hint.
    const restated = named.filter(inside).some((d) => !others.some((o) => movedFromTo(words, d.words, o.words)));
    if (restated) return [];
    const out = new Map<string, DayAheadNamed>();
    for (const d of others) {
      if (!old.has(d.day) && !out.has(d.day)) out.set(d.day, d);
    }
    return [...out.values()].sort((a, b) => (a.day < b.day ? -1 : 1)).slice(0, DATE_HINT_TUNABLES.SHOWN);
  } catch {
    return [];
  }
}

/** "from <was> to <now>" (or until, through, →) in `text`, the two as written. */
function movedFromTo(text: string, was: string, now: string): boolean {
  const esc = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\bfrom\\s+(?:the\\s+)?${esc(was)}\\s*,?\\s*(?:to|until|till|through|→|->)\\s+(?:the\\s+)?${esc(now)}`, "i").test(text);
}

/** One row for an entry that was shown any. Never throws; false when nothing was written. */
export function noteDateHintShown(store: Store, entryId: string, days: readonly DayAheadNamed[]): boolean {
  if (days.length === 0) return false;
  try {
    return store.appendEvent({ name: DATE_HINT_SHOWN_EVENT, day: store.livedDay(), ref: entryId, payload: { days: days.map((d) => d.day) } }) > 0;
  } catch {
    return false;
  }
}

// ── dated obligations, asked for at the source (P8 lane W, 2026-12-06) ───────
//
// Step 0: of 26 real deadlines, about 10 were held only as a sentence inside
// another memory and 5 never saved, 4 of those by sessions that wrote
// themselves up after the item was said. So the asks say it once: a dated
// thing the person must do is its own dated memory. The Skeptic's two blocks
// are in the words: precision (due tomorrow or later, not already done, at
// most 3, so a same-day "do this tonight" is not saved as a reminder) and who may
// make a reminder speak (`saidBy` and `remind` as they exist: the owner's own
// words speak plain; only the assistant's stay quiet, Coming up only, until
// the owner confirms). Lab's judging (12-06): most deadlines worth raising
// need lead time, so one that needs preparing is dated the day the prep should
// start. A single day, not a range: a range is listed in Coming up as due on
// every day inside it (`briefing.ts#horizonFor`), a daily line for weeks; ranges
// wait until the forward key shows lead time is wanted more than quiet. The
// engine holds a narrower speaker rule (`counterpart-deposit.ts#speakerQuiets`):
// a plain sent with `saidBy` inferred, or one it could not read, is stored
// quiet; `self` stands as sent (the counterpart's own checks are plain on the
// owner's standing rule), so "only you said it: quiet" stays an ask in words.

/** The Stop ask's clause (and the other hosts' asks): whether, not how — no field names (`stop-ask-quiet.test.ts`). Last in the ask's list, so it moves nothing above it. */
export const DATED_ASK_CLAUSE = "a dated thing they must do: its own dated entry, if after today and not done (3 at most)";

/** On `session_end`'s entry `eventDate` (not its admission, which stays as short as it was): the whole rule, with its fields. */
export const DATED_RULE =
  "Something they must do by a date, or were told they must, is its own entry with this: only if after today and not done this session, 3 at most; if it needs preparing, the day the prep should start, the real due day kept in the words (\"due 03-08; prep from 02-22\"). Remind plain for a check or follow-up you set yourself, and for what they asked; quiet for an obligation of theirs that only you stated, until they confirm. A bare \"ok\" or \"yes\" to something read out, or to someone else's ask, is not their words.";

/** The write-up's (next-session and night catch-up, `mcp/write-up.ts`): the same, read second-hand. */
export const DATED_WRITE_UP_RULE =
  "Something they must do by a date, or were told they must, due after the day it was said and not done in it: its own entry with eventDate, not a line inside another, 3 at most per part; if it needs preparing, date it the day the prep should start, the real due day kept in the words. Who said it is less sure second-hand: remind plain when the owner's own words say it (saidBy owner) or for a check that session set itself; an obligation of theirs that only the assistant or someone else stated, or in doubt, quiet; a bare \"ok\" or \"yes\" to what was read out or asked by someone else is not their words.";

/** Beside an entry `dateHints` found days in (`McpServer#dateHintOf`). */
export function dateHintNote(id: string, days: readonly DayAheadNamed[], plain = false): string {
  const named = days.map((d) => (d.words === d.day ? d.day : `${d.day} ("${d.words}")`)).join(" and ");
  // A plain reminder left undated for another day (DB4): it stays plain only if said again.
  const how = plain ? "with remind: plain, as the reminder it replaces was" : "the day the prep should start, if it needs preparing; remind quiet if it is theirs and they did not say it";
  return `This names ${named} but has no eventDate, so it will not come back then. If it is something to do or that happens then, revise it: updates: ${id} and eventDate (${how}). If not, leave it.`;
}

// ── one obligation, one dated memory (P8 lane W, 2026-12-06) ────────────────
//
// The Skeptic's second block: "3 at most" bounds one hand-back, not a day, and
// one deadline in the step 0 key was restated in four sessions across three
// folders. A write that carries a NEW `eventDate` (not a revision) is shown the
// nearby memories whose date is not past and lies within a few days of its own (`McpServer#sameDatedOf`, the
// write's own neighbours: words or meaning, any folder it may see), the way
// `close-hint.ts` lists what a write looks like it settles. The writer folds a
// copy in; nothing is merged here, since a nearby date can be another
// obligation.

/** Working defaults, held lightly (2026-12-06). Read at use. */
export const SAME_DATED_TUNABLES = {
  /** The switch. Off: no list, nothing counted. */
  ON: true as boolean,
  /** At most this many already-dated neighbours listed beside one write. */
  SHOWN: 3 as number,
  /** Listed only when the two dates lie within this many days of each other. */
  NEAR_DAYS: 3 as number,
};
/** Each write that listed any (ref: the entry). */
export const SAME_DATED_SHOWN_EVENT = "write.same-dated.shown";

export const SAME_DATED_HINT =
  "These memories near this one already hold a date close to its date. If one is the same obligation, keep one reminder: put what is new into that one with updates: its id (with this eventDate if this date is the right one), then end this one's date (updates: this id, eventDate: \"none\"). If it is something else, leave both.";
