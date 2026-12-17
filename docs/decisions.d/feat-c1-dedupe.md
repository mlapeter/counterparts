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
- **C1 is now narrower than "novelty under ~0.1": it settles only same-words retellings** (for Mike).
  A telling that adds one content word ("Prefers aisle seats on long flights." → "…, always.", cos
  0.968) is not settled. That is the safe side, and the reviews chose it.
- The review of #1016 and its delta review (lightly held): meaning and word overlap alone settled
  different facts at cos 0.90–0.99: son/daughter, mother/father (0.899 even with titles of their
  own), he/she, his/her, our/their, up/down, before/after, in/out, on/off, over/under, must/might,
  some/all, are/were, husband/wife, boyfriend/girlfriend, uncle/aunt, grandma/grandpa,
  yesterday/tomorrow, today/tomorrow, Tuesday/Thursday, kitchen/bathroom tasks, like/don't like,
  will/won't, can/cannot, is/isn't, two/three, first/second, a done run faded under a plan,
  Anna/Ben, hijo/hija, hermano/hermana, a Russian line read by its ASCII words alone, and the same
  project note across two folders. A pair now settles only when also:
  - neither is an open item (`meta.unresolved`), and both were written in the same folder
    (`origin_scope`; on /try/ and claude.ai there is one);
  - neither body has a letter outside ASCII: the word rules read English only, and comparing just
    the ASCII words of a mixed line called a changed Russian line a copy at words 1.00. Skipping is
    the safe choice over tokenising every script, since the negations and the closed classes below
    would still be English only;
  - negation is the same on both sides (not, no, never, n't, cannot…);
  - no substitution in a closed class: person (pronouns, possessives), place and order (in/out,
    up/down, before/after…), amount (some/all…), modal, tense (is/are/was/were, has/had…), kin and
    gender, day and time (weekdays, months, yesterday/today/tomorrow/tonight), count (numbers in
    digits or words, first/second). A word on one side only is still a retelling ("after breaking
    their ankle"; "(around August 2026)" dropped); "about"/"around" right before a day or number
    reads as part of it;
  - every other word either side lacks meets one on the other side by its root (an irregular past
    to its base, then `store/stem.ts`: broke/breaking, month/months) or by the embedder's word
    cosine at `RETELL_WORD_MATCH` 0.79 (children/kids 0.87, photo/picture 0.799 pass; hijo/hija
    0.78, boyfriend/girlfriend 0.72, husband/wife 0.72 do not). The margin is thin on both sides,
    which is why kin words are a class too. Two different words with one vector don't match. Only
    articles and pure connectives (a, an, the, and, of, to, that, which) are let go.
  - Spanish kin words (hijo/hija, hermano/hermana) are in the kin class by name. Other
    unaccented non-English pairs are not covered by any rule written for them.
- The closest copy wins, the session's own only on a tie (an older exact copy over a same-session
  0.93).
- Deleting the newer memory leaves the older faded until the sweep erases the newer: that is how
  `headOf` reads any settle.
- Decided by the ROADMAP seat, confirmed 12-16: a deleted memory frees its words only for an awake
  write. A write-up and the night's catch-up still treat them as said.
- Not changed: `detectSlot` reads `about` off the row, which the door marks after the deposit, so a
  sent `about` is not yet there when the slot detector reads it. `detectRetelling` is told the mark
  the door will write. The slot detector's same blind spot is left for its own change.
