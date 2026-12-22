/**
 * LT3-P: THE OWNER'S STANDING PREFERENCES, IN FULL WHEN A TURN CUES THEM — AN
 * EXPERIMENT (2026-12-01, Mike 05:44: "yes build the preferences experiment";
 * brief `LT3-loud-tier-replay.md`, 05:44 section). His context, 05:42: "things
 * like no quote blocks need to be mentioned a lot because it gets forgotten a
 * lot".
 *
 * THE RULE. On an ambient turn, a memory that is an owner preference ABOUT HIM
 * OR US (`owner-preference.ts#aboutOwnerPreference`, built on the one wider
 * definition LT3-D exempts by; Mike 08:11, "go with the lean") and that the turn CUED into the quiet tier — today's footnote
 * candidacy, nothing new: the gate footnoted it, by the turn's words or
 * meaning, not as a quiet pointer (`via: "link"`) or a see-also — is shown IN
 * FULL, with its id, in its own block, instead of as an 80-byte title. At most
 * `LT3P_MAX_PER_TURN` a turn, strongest first; the rest stay titles.
 *
 * THIS BYPASSES THE LOUD TIER'S FLOOR (4.5 units, `FLOOR_STRONG`) for these
 * memories: an experiment, named as one here and in the CONTRACT. The loud
 * tier itself is untouched.
 *
 * ONCE PER SESSION PER PREFERENCE, to start: a memory shown is never shown
 * again in the session (the gate state's dedup), and a shown preference is
 * recorded as a full showing (gate-state tier `surfaced`, `via: "preference"`;
 * the decision row's `surfaced` stays loud only), so a reply quoting it is
 * credited as a loud one's would be and a rating names it in the `loud` lane.
 *
 * THE ARMS. `lt3p-prefs` in `arms.ts`, 2026-12-15 to 2027-01-12 (after OQ4's last day),
 * independent of OQ4's and LT3-D's hashes. "new" shows the pick in full; "old" shows it as a title, as today,
 * and logs it as the pick (the shadow pick). A turn with no arm for it runs
 * today's path and writes nothing new. Both arms write `RecallDecision.lt3p`.
 *
 * BYTES. Under pressure a full preference gives way to its title after the
 * beliefs slot and before any footnote is cut (`render.ts`, lane `preference`
 * in `trimmed`), so it never starves the titles silently; the row says how
 * many were degraded.
 *
 * NARROWED 2026-12-18 (Mike 08:35, after the first read found about half the
 * picks were not rulings): the marker now also asks for a standing ruling's
 * shape (`owner-preference.ts#standingShape`: no reminder date, no idea
 * (`proposed`), no unattributed v12-era row, no counterpart self note, no
 * thanks). The arm and its assignment are unchanged.
 *
 * Pure: the caller hands the gate's footnotes and the test.
 */

/** The arm's name in `arms.ts#ARMS` and on the decision rows. Never renamed while live. */
export const LT3P_ARM = "lt3p-prefs";

/** One footnote the gate chose, as the pick reads it. */
export interface PickCandidate {
  readonly id: string;
  /** A quiet pointer (`linkOnly`) or a see-also: not cued by the turn. */
  readonly uncued: boolean;
}

/**
 * The turn's picks: cued footnotes that are owner preferences, in the gate's
 * order, at most `max`; and the ones past `max` (`capped`).
 */
export function pickPreferences(
  footnotes: readonly PickCandidate[],
  isPreference: (id: string) => boolean,
  max: number,
): { picks: string[]; capped: string[] } {
  const all = footnotes.filter((f) => !f.uncued && isPreference(f.id)).map((f) => f.id);
  const n = Math.max(0, Math.floor(max));
  return { picks: all.slice(0, n), capped: all.slice(n) };
}
