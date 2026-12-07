### Decided by ROADMAP and the P8 lane S3 builder, 2026-12-07 (transcript search adopts PC1's marker)

- Decided by ROADMAP 12-07: Claude Code's file is indexed per prompt stretch only when PC1's on-marker vouches for
  that stretch's prompt, by the same matcher capture uses (`lifecycle.ts#vouchedStarts`, split out of
  `gatePrompts`) over the same prompt starts (`transcript.ts#parseTranscript`, which now also gives each start's file
  line). This replaces the Stop-only rule. The straddle is refused, `!` lines are refused, host-started turns ride
  the stretch before them as in capture (PC2 will revisit them).
- Decided by ROADMAP 12-07, lightly held: a Claude Code session with no marker is refused, including everything from
  before the store's first marker, so search covers sessions from the release that writes markers on; the notice and
  doctor say "from this version on", and doctor names the day (`spans/prompt-marks-since.json`). Spans keep their own
  rule. Why lightly: reversible (the files are still there to read), and in the harness three days of logs did as
  well as thirty (n=51).
- Decided by the P8 lane S3 builder, 2026-12-07, lightly held: what no typed prompt governs (lines before a session's
  first prompt) is refused too. Capture keeps it under the old rule; the reader refuses anything unmarked.
- Decided by the P8 lane S3 builder, 2026-12-07, lightly held: a session's markers are read from every scope, not only
  one. A marker's `from` counts turns of the session's one file, and a marker written in any on folder says "on when
  typed". Capture reads only its Stop's scope, so the reader can keep a turn capture refused when the prompt and its
  Stop ran in different folders; each turn's own working directory is still checked at every answer.
- Decided by the P8 lane S3 builder, 2026-12-07, lightly held: a refused last stretch is held, not passed (the cursor
  stops at its start), because the host may write a prompt's line before its hook writes the marker, and a refusal
  the cursor passes is for good. The session's marker count joins its change token, so it is read again when a
  marker lands, not every refresh. Markers that will not read index nothing and move no cursor.

What remains open: host-started turns (PC2); the model writing about paused text after a resume (authorship, not
capture); spans' own observer-set-later and wandered-into-an-off-subfolder cases (a cwd per span, a store change).
