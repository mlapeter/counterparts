### Decided by ROADMAP and the P8 lane S3 builder, 2026-12-07 (transcript search adopts PC1's marker)

- Decided by ROADMAP 12-07: Claude Code's file is indexed per prompt stretch only when PC1's on-marker vouches for
  that stretch's prompt, by the same matcher capture uses (`lifecycle.ts#vouchedStarts`, split out of
  `gatePrompts`) over the same prompt starts (`transcript.ts#parseTranscript`, which now also gives each start's file
  line). This replaces the Stop-only rule. The straddle is refused, `!` lines are refused, host-started turns ride
  the stretch before them as in capture (PC2 will revisit them).
- Decided by ROADMAP 12-07, lightly held: a Claude Code file with no marker is refused, including everything from
  before the store's first marker, so search of Claude Code's files covers sessions from the release that writes
  markers on; the notice and doctor say "from this version on", and doctor names the day
  (`spans/prompt-marks-since.json`). Why lightly: reversible (the files are still there to read), and in the harness
  three days of logs did as well as thirty (n=51).
- Decided by ROADMAP 12-07 (Q2b), in the fix round: spans keep the Stop-only rule for text before the cut, since they
  age out in three days. So the "Claude Code's file answers alone" fence (the review of #965, B3) applies only to a
  session with an on-marker; a session with none is answered from its spans and its file is not read. Cost: a session
  that began before the cut and went on after it has markers, so its file answers alone and its pre-cut part is in
  neither.
- Decided by the P8 lane S3 builder, 2026-12-07, lightly held: what no typed prompt governs (lines before a session's
  first prompt) is refused too. Capture keeps it under the old rule; the reader refuses anything unmarked.
- Decided by the P8 lane S3 builder, 2026-12-07, lightly held: a session's markers are read from every scope, not only
  one. A marker's `from` counts turns of the session's one file, and a marker written in any on folder says "on when
  typed". Capture reads only its Stop's scope, so the reader can keep a turn capture refused when the prompt and its
  Stop ran in different folders; each turn's own working directory is still checked at every answer.
- Decided by the P8 lane S3 builder in the fix round, 2026-12-07, lightly held: the asking session's turns after its
  last recorded Stop (the stretch it is in, its own question included) are not hits of its own search; all of it
  before its first Stop. Its earlier stretches are, and another session sees the running one. By the Stop rather
  than by the current prompt's line in the file: the Stops are already loaded for both sources and the spans-only
  install, no file is parsed at the answer, and a person types after a Stop lands. Cost: an earlier stretch of the
  same session with no Stop (an interrupted turn) is hidden from that session until the running turn's Stop.
- Accepted by the coordinator 12-07: host-started turns ride the previous stretch, as in capture (PC2 revisits
  both together); markers count from every scope; lines before the first prompt are refused; a refused last
  stretch is held (below); after the prompts file rotates, a rebuild refuses old sessions (NOTES); the 498 ms first
  query over its 150 ms budget is noted (NOTES), with caching the parse as the next step if real refreshes are slow.
- Decided by the P8 lane S3 builder, 2026-12-07, lightly held: a refused last stretch is held, not passed (the cursor
  stops at its start), because the host may write a prompt's line before its hook writes the marker, and a refusal
  the cursor passes is for good. The session's marker count joins its change token, so it is read again when a
  marker lands, not every refresh. Markers that will not read index nothing and move no cursor.

What remains open: host-started turns (PC2); the model writing about paused text after a resume (authorship, not
capture); spans' own observer-set-later and wandered-into-an-off-subfolder cases (a cwd per span, a store change).
