/**
 * WHAT COUNTS AS AN OWNER'S STANDING PREFERENCE (2026-12-01): LT3-P shows one
 * in full when a turn cues it (`prefs.ts`), and HB1's habituation exempts it.
 * Pure; no store. (LT3-D's wider test, `ownerPreference`, went with LT3-D on
 * 2026-12-22.)
 */

/**
 * LT3-P'S PICK (Mike, 12-01 08:11: "go with the lean", lightly held; review of
 * #887): the set shown in full: about the owner or us, AND not said by the
 * counterpart or inferred — the owner's words, or a row from before `said_by`
 * (NULL). An inferred guess about him is never shown in full as his
 * preference. A missing row is never picked (nothing to show). Since
 * 2026-12-18 it must also have a standing ruling's shape (`standingShape`);
 * HB1's habituation exemption reads this same test, so it narrows too.
 */
export function aboutOwnerPreference(row: PreferenceRow | undefined): boolean {
  if (row === undefined) return false;
  const about = row.about ?? null;
  const saidBy = row.said_by ?? null;
  if (!((about === "owner" || about === "us") && saidBy !== "self" && saidBy !== "inferred")) return false;
  return standingShape(row);
}

/** The fields the pick reads. Every one past `about` and `said_by` is optional: a missing field excludes nothing. */
export interface PreferenceRow {
  readonly about?: string | null;
  readonly said_by?: string | null;
  readonly kind?: string | null;
  readonly status?: string | null;
  readonly event_date?: string | null;
  readonly occurred_on?: string | null;
  readonly learned_on?: string | null;
  readonly title?: string | null;
}

/**
 * NARROWED 2026-12-18 (Mike 08:35, after LT3-P's first read: about half the
 * picks were not rulings — dated events, thanks, family news, other people's
 * words, the counterpart's own chapters, stale one-offs). A STANDING ruling,
 * by the fields the store already keeps:
 *
 *   - no `event_date`: a date to be reminded on is a dated event or deadline,
 *     not a standing way of working;
 *   - no `status` of `proposed`: an idea, not a ruling. `planned` and `asked`
 *     are NOT filters: on the 12-18 copy they dropped 6 real rulings for 8
 *     non-rulings (writers mark rulings with them too), and a ruling dropped
 *     here also loses HB1's exemption and can fade (review of #1042);
 *   - not an unattributed row written since `said_by` existed: `said_by` empty
 *     while `status` or `occurred_on` is set (the v12 marks), or learned on or
 *     after `SAID_BY_SINCE`, means the writer did not mark it as the owner's
 *     words; on the 12-18 copy nearly every such pick was an event, another
 *     person's words or the counterpart's own. A row learned before v12 with
 *     none of the marks still passes, as its rulings do;
 *   - not kind `self` unless the owner said it: the counterpart's own chapters
 *     and self notes go; an owner's ruling about the counterpart (kind `self`,
 *     `said_by` owner) stays;
 *   - one tiny word cue, for the one shape no field marks: a title that records
 *     a thanks (`THANKS_TITLE`).
 *
 * `occurred_on` alone is NOT a filter: it is the day a ruling was said as much
 * as the day an event happened (most owner rulings since October carry it).
 * What still passes: owner-said family news and one-off events with no status,
 * which no field tells from a ruling.
 */
export function standingShape(row: PreferenceRow): boolean {
  if ((row.event_date ?? null) !== null) return false;
  const status = row.status ?? null;
  if (status === "proposed") return false;
  const saidBy = row.said_by ?? null;
  if (saidBy === null && (status !== null || (row.occurred_on ?? null) !== null || (row.learned_on ?? "") >= SAID_BY_SINCE)) return false;
  if ((row.kind ?? null) === "self" && saidBy !== "owner") return false;
  if (THANKS_TITLE.test(row.title ?? "")) return false;
  return true;
}

/** The day `said_by` came in (0.3.12, store v12): an empty `said_by` on a row learned since is unattributed, not old. */
export const SAID_BY_SINCE = "2026-10-08";

/** A title that records a thanks ("… with thanks", "thanked me"): the one word cue the pick keeps. */
export const THANKS_TITLE = /\b(thanks|thanked|thank you)\b/i;
