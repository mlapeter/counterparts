/**
 * AN OWNER RULING OR STANDING PREFERENCE — one definition (2026-12-01): LT3-D
 * never holds one back (`demote.ts`), and LT3-P shows one in full when a
 * turn cues it (`prefs.ts`). Mike, 12-01 05:42: "if anything we do loses those standing
 * preferences that would be a downside". Pure; no store.
 *
 * The store has no ruling or preference marker, so the nearest fields stand
 * in, erring toward including:
 *
 *   - THE OWNER'S OWN BY ITS FIELDS (`store#ownerKeptRow`, the rule the era's
 *     exempt reads too): in the core (`promoted_identity`), `protected`, about
 *     the owner or us, or said by the owner; or
 *   - a tag that reads as a ruling or preference (`PREFERENCE_TAG`, `_` and
 *     `-` read as spaces); or
 *   - no row to read: counted as one (the safe side for a hold).
 *
 * What it misses: a ruling the counterpart wrote down as its own work note
 * (`said_by` self, `about` work, no such tag) — no field says what it is.
 */
import { ownerKeptRow } from "../store/index.js";

export function ownerPreference(
  row:
    | {
        readonly said_by?: string | null;
        readonly about?: string | null;
        readonly promoted_identity?: number | null;
        readonly protected?: number | null;
      }
    | undefined,
  tags: readonly string[] = [],
): boolean {
  if (tags.some((t) => PREFERENCE_TAG.test(t.replace(/[_-]+/g, " ")))) return true;
  if (row === undefined) return true;
  return ownerKeptRow(row);
}

/**
 * A free-text tag that says the memory is a ruling, a preference or how we
 * work (`memory_tags`, the writer's own words: "feedback", "rulings", "mike
 * ruling", "standing preferences", "how we work", "style guide", "working with
 * mike", "pref", …), matched after `_` and `-` are read as spaces. Not a marker
 * anyone keeps on purpose, so it only ever ADDS a memory. "rules" alone is
 * left out: on the 12-01 copy it named a subreddit's rule and a benchmark's.
 */
export const PREFERENCE_TAG = /\b(feedback|rulings?|prefs?|preferences?|standing|how (we|i|mike) works?|how i work|working with|style guide|house rules)\b/i;

/**
 * LT3-P'S PICK (Mike, 12-01 08:11: "go with the lean", lightly held; review of
 * #887): the narrower set shown in full. Its own test, not `ownerPreference`
 * narrowed (which stays wide for LT3-D's exemption, and passes anything about
 * the owner or us whoever said it): about the owner or us, AND not said by the
 * counterpart or inferred — the owner's words, or a row from before `said_by`
 * (NULL). An inferred guess about him is never shown in full as his
 * preference. A missing row is never picked (nothing to show).
 */
export function aboutOwnerPreference(row: { readonly about?: string | null; readonly said_by?: string | null } | undefined): boolean {
  if (row === undefined) return false;
  const about = row.about ?? null;
  const saidBy = row.said_by ?? null;
  return (about === "owner" || about === "us") && saidBy !== "self" && saidBy !== "inferred";
}
