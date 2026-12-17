### Decided by the TRY8 builder, 2026-12-17, lightly held (the first meeting's name, one memory per answer, the demo's intro and starter notes)

- From ROADMAP's prod walk of TRY7 (ledger 12-17 12:30). Every host's `tools/list` is byte-identical before and after
  (sha256 of each host's list, with and without transcripts and the small writer tier, and the demo's tools).
- **The name is cut back to the name in core** (`onboarding.ts#meetName`), for every host: a leading "their/my name
  is", "call me", "I'm", "it's", "they go by", the template's own "they like to be called", a greeting, the quotes
  and the trailing punctuation come off. A name of several words, or with a period inside ("Dr. Okafor"), stays
  whole. "J.R." loses its last period, and the template's own period puts it back.
- **One answer, one memory: the meet step skips, rather than the script telling the model to use meet instead of
  remember.** `meet`'s schema has no feelings or salience, and every host's tool list is held byte for byte (claude.ai's
  is at its ceiling), so "meet instead" would make the poorer memory the only one. Instead an answer step (never
  `name`) whose answer says what a memory kept in the last 30 minutes already says keeps nothing new, records that
  memory as the step's answer (the second session's line reads it), and says so (`stored: 0`, `already: <id>`, "Nothing
  new stored: ..."). "Says" is the store's one lexical similarity (the one `updates` resolves by) at 0.35, against the
  best match or all of them together; measured on invented pairs, a summary of the same week scored 0.50–0.55 and an
  unrelated memory from the same message 0.10. The window is by the store's clock, not by session, because `remember`
  and `meet` can name different sessions on the same host.
- **Not covered: meet first, then remember.** The script (every host) now says one memory per answer and not to keep
  it again with remember after meet has; the demo's frame says remember first (with feelings), then meet in the same
  words. A model that ignores both still makes two.
- **The demo's step 1 is the choice only** (`demo.ts#DEMO_MEET_FIRST_STEP`), matched on core's own `firstStep(true)`
  lines: the demo's wake offer already introduced it. Hosted's script is unchanged here; its offer line asks the
  model to make the offer through `meet`, so the script's introduction is the first one there.
- **The demo's frame names the starter notes by title** (`DEMO_TOLD_LINE`), from `toldSet("demo")` (pure), the demo's
  own four first. The scripted test proves the frame's bytes, not that a real model recalls; that is the next live walk.
