### Decided by the TRY8 builder, 2026-12-17, lightly held (the first meeting's name, one memory per answer, the demo's intro and starter notes)

- From ROADMAP's prod walk of TRY7 (ledger 12-17 12:30). Every host's `tools/list` is byte-identical before and after
  (sha256 of each host's list, with and without transcripts and the small writer tier, and the demo's tools).
- **The name is cut back to the name in core** (`onboarding.ts#meetName`), for every host: a leading "their/my name
  is", "call me", "I'm", "it's", "they go by", the template's own "they like to be called", a greeting, the quotes
  and the trailing punctuation come off. A name of several words, or with a period inside ("Dr. Okafor"), stays
  whole. "J.R." loses its last period, and the template's own period puts it back.
- **One answer, one memory: the meet step skips, rather than the script telling the model to use meet instead of
  remember.** `meet`'s schema has no feelings or salience, and every host's tool list is held byte for byte (claude.ai's
  is at its ceiling), so "meet instead" would make the poorer memory the only one. Instead an open-question step
  (week, work, origin, saturday, the retired love; never name, style or address) whose answer says what a memory kept
  in the last 30 minutes already says keeps nothing new, records that memory as the step's answer (the second session's
  line reads it), and says so (`stored: 0`, `already: <id>`, "Nothing new stored: <id> ... ("<its words>") ... If their
  answer is a different thing, keep it with remember."). Candidates: live, about the owner or unmarked, not a starter
  note, not a meeting answer, not held. "Says" is the store's one lexical similarity (the one `updates` resolves by) at
  0.45, against the best match or all of them together. Measured on invented pairs: the same week said again 0.47–0.55
  (0.51 for a week kept as two memories and summed up in one answer); a related but different thing 0.13–0.39 (a long
  Saturday run against their morning runs 0.33); unrelated 0.10. A false skip loses an answer, which is worse than a
  copy, so the bar sits above the related ones; the demo's frame asks for the same words in both, which score near 1.
  The window is the store's clock (`created_at`), not a session, because `remember` and `meet` can name different
  sessions on the same host. A skipped step's recorded answer is remember's row: it has no "(from onboarding)" mark and
  whatever `saidBy` the remember call gave.
- **Not covered: meet first, then remember.** The script (every host) now says one memory per answer, not to keep it
  again with remember after meet has, and name and style go to meet only; the demo's frame says remember first (with
  feelings) then meet in the same words, for the four open questions only. A model that ignores both still makes two.
- **The demo's step 1 is the choice only** (`demo.ts#DEMO_MEET_FIRST_STEP`), matched on core's own `firstStep(true)`
  lines: the demo's wake offer already introduced it. Hosted's script is unchanged here; its offer line asks the
  model to make the offer through `meet`, so the script's introduction is the first one there.
- **The demo's frame names the starter notes by title** (`DEMO_TOLD_LINE`), from `toldSet("demo")` (pure), the demo's
  own four first. The scripted test proves the frame's bytes, not that a real model recalls; that is the next live walk.
