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
import { daysAheadNamed } from "./time.js";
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
// engine holds the speaker rule too: `remind: plain` beside an explicit
// `saidBy` self or inferred is stored quiet (`server-args.ts#quietUnlessOwner`).
// The owner's confirming is an `updates` with `remind: plain` and `saidBy:
// owner`: the date carries over (`counterpart.ts#carryReminder`).

/** The Stop ask's clause (and the other hosts' asks): whether, not how — no field names (`stop-ask-quiet.test.ts`). */
export const DATED_ASK_CLAUSE =
  "anything they must do by a date, or were told they must: its own dated entry if due after today and not done here (3 at most)";

/** `session_end`'s admission: the whole rule, with its fields. */
export const DATED_RULE =
  "Something they must do by a date, or were told they must: its own entry with eventDate, not a line inside another; only if due tomorrow or later and not done this session, 3 at most; if it needs preparing, date it the day the prep should start. saidBy owner: remind plain; said only by you: quiet until they confirm it.";

/** The write-up's (next-session and night catch-up, `mcp/write-up.ts`): the same, read second-hand. */
export const DATED_WRITE_UP_RULE =
  "Something they must do by a date, or were told they must, due after the day it was said and not done in it: its own entry with eventDate, not a line inside another, 3 at most per part; if it needs preparing, date it the day the prep should start. Who said it is less sure second-hand: remind plain only when the owner's own words say it (saidBy owner); otherwise, or in doubt, quiet.";

/** Beside an entry `dateHints` found days in (`McpServer#dateHintOf`). */
export function dateHintNote(id: string, days: readonly DayAheadNamed[]): string {
  const named = days.map((d) => (d.words === d.day ? d.day : `${d.day} ("${d.words}")`)).join(" and ");
  return `This names ${named} but has no eventDate, so it will not come back then. If it is something to do or that happens then, revise it: updates: ${id} and eventDate (the day the prep should start, if it needs preparing), remind quiet unless they said it themselves. If not, leave it.`;
}

// ── one obligation, one dated memory (P8 lane W, 2026-12-06) ────────────────
//
// The Skeptic's second block: "3 at most" bounds one hand-back, not a day, and
// one deadline in the step 0 key was restated in four sessions across three
// folders. A write that carries a NEW `eventDate` (not a revision) is shown the
// nearby memories that already hold a live date (`McpServer#sameDatedOf`, the
// write's own neighbours: words or meaning, any folder it may see), the way
// `close-hint.ts` lists what a write looks like it settles. The writer folds a
// copy in; nothing is merged here, since a nearby date can be another
// obligation.

/** At most this many already-dated neighbours listed beside one write. */
export const SAME_DATED_SHOWN = 3;
/** A dated neighbour whose date ended more than this many days ago is past, not a copy. */
export const SAME_DATED_GRACE_DAYS = 7;
/** Each write that listed any (ref: the entry). */
export const SAME_DATED_SHOWN_EVENT = "write.same-dated.shown";

export const SAME_DATED_HINT =
  "These nearby memories already hold a date. If one is the same obligation, keep one reminder: clear this one's date (updates: this id, eventDate: \"none\") and put anything new into that one with updates: its id. If it is something else, leave both.";
