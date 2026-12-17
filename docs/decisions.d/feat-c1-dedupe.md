### Decided by the C1 builder, 2026-12-16, lightly held (near-copies and re-saves)

- Mike, 2026-12-16 (option 1): at very low novelty the engine keeps the new memory and fades the
  older as `changed`, recorded, shown in the result, and undoable by the session. Built as
  `reconsolidation.ts#detectRetelling`, called in core deposit before the slot detector, so
  `remember`, `session_end`, write-ups and the CLI all get it.
- Decided by the C1 builder, lightly held: the bar is cos ≥ 0.895 (`RETELL_COSINE`), not 0.9. The
  /try/ pair the decision was made on measured 0.898 (novelty 0.10 as shown) on the static table,
  body only. The ROADMAP note's pair "B" (the short "trying to get back into running" against the
  ankle superset) is 0.725 (novelty 0.28): the stored 0.10 and 0.03 were A1→A2 and A2→B2, which both
  settle. B as labelled does not.
- The review of #1016 (fix round, the reviewer's four gates, lightly held): meaning and word overlap
  alone settled different facts at cos 0.90–0.98: son/daughter, mother/father (0.899 even with
  titles of their own), Tuesday/Thursday standups, kitchen/bathroom tasks, like/don't like,
  will/won't, can/cannot, is/isn't, two/three kids, first/second time, a done run faded under a
  plan, Anna/Ben, and the same project note across two folders. A pair now settles only when also:
  - neither is an open item (`meta.unresolved`): an open task is never faded off Still open;
  - both were written in the same folder (`origin_scope`); on /try/ and claude.ai there is one;
  - negation is the same on both sides (not, no, never, n't, cannot…); a difference is the slot
    detector's;
  - no two-sided particular: each side naming a day, a month or a number (digits or words, "first"
    and "second" too) the other lacks; one-sided is fine (the newer dropping "around August 2026");
  - every content word either side has that the other lacks has a near-synonym there, by the
    embedder's word cosine at `RETELL_WORD_MATCH` 0.6 (children/kids 0.87, photo/picture 0.80,
    broke/breaking 0.72 pass; son/daughter 0.31, two/three 0.24, mother/father 0.23,
    kitchen/bathroom 0.15, blue/green 0.06, Anna/Ben 0.09 do not). Two different words with one
    vector (a stand-in embedder, or both off the table) don't match. A longer retelling that adds a
    new content word ("early" morning flights) is therefore left alone: the safe side.
- The closest copy wins, the session's own only on a tie (an older exact copy over a same-session
  0.93).
- Deleting the newer memory leaves the older faded until the sweep erases the newer: that is how
  `headOf` reads any settle.
- Decided by the ROADMAP seat, confirmed 12-16: a deleted memory frees its words only for an awake
  write. A write-up and the night's catch-up still treat them as said.
- Not changed: `detectSlot` reads `about` off the row, which the door marks after the deposit, so a
  sent `about` is not yet there when the slot detector reads it. `detectRetelling` is told the mark
  the door will write. The slot detector's same blind spot is left for its own change.
