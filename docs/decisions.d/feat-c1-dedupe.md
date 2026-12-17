### Decided by the C1 builder, 2026-12-16, lightly held (near-copies and re-saves)

- Mike, 2026-12-16 (option 1): at very low novelty the engine keeps the new memory and fades the
  older as `changed`, recorded, shown in the result, and undoable by the session. Built as
  `reconsolidation.ts#detectRetelling`, called in core deposit before the slot detector, so
  `remember`, `session_end`, write-ups and the CLI all get it.
- Decided by the C1 builder, lightly held: the bar is cos ≥ 0.895 (`RETELL_COSINE`), not 0.9. The
  /try/ pair the decision was made on measured 0.898 (novelty 0.10 as shown) on the static table,
  body only. The ROADMAP note's pair "B" (the short "trying to get back into running" against the
  ankle superset) is 0.725 (novelty 0.28): the stored 0.10 and 0.03 were A1→A2 and A2→B2, which both
  settle. B as labelled does not, and lowering the bar to reach it would take in far more than
  Mike's "under ~0.1".
- Decided by the C1 builder, lightly held: beside the brief's word floor (0.55) and same kind and
  `about`, a pair where EACH side names a particular the other lacks (a capitalised word or a
  number) is two things, not a retelling (`twoParticulars`). On the static table "Anna renewed the
  registration…" / "Ben renewed…" is 0.95 by meaning and 0.97 by words, Tuesday's and Thursday's
  meeting 0.95 / 0.89, morning 3 and morning 4 of a count 0.99 / 1.00: all passed both gates, and
  the repo's own E3 test calls the Anna/Ben pair wrong. One-sided stays a retelling (the newer
  dropping "(around August 2026)"). It reads any capitalised word, so two sentences opened by different words ("Kids love…" /
  "Children love…", 0.98) are also left unsettled: the safe side. Revert: drop the one
  `twoParticulars` line in `detectRetelling`.
- Decided by the ROADMAP seat, confirmed 12-16: a deleted memory frees its words only for an awake
  write. A write-up and the night's catch-up still treat them as said.
- Not changed: `detectSlot` reads `about` off the row, which the door marks after the deposit, so a
  sent `about` is not yet there when the slot detector reads it. `detectRetelling` is told the mark
  the door will write. The slot detector's same blind spot is left for its own change.
