### Decided by the PC2 builder, 2026-12-07, lightly held (the pause gaps PC1 left)

- Decided by the PC2 builder, 2026-12-07, lightly held (narrowed in the fix round of #974): a turn the host starts
  on its own while the session is idle (`promptSource: "system"`, a `turnOrigin` other than `human`, and an origin
  kind, `wakeupSource` or `scheduledTaskId`; never a `turnCompanion` or a line with `sourceToolUseID`: a hand-back,
  another session's message, a task notification, a cron fire) is a prompt start that needs its own on-marker. Why:
  UserPromptSubmit fires for each of them (measured on Claude Code 2.1.339), so the marker is the same evidence a typed
  prompt has, and no hand-back in an on folder is lost. An unmeasured kind with an origin kind (`auto-continuation`)
  is a start too, refused unless a marker vouches; `turnOrigin` `system`, `host_synthetic` or `sdk` with none of the
  marks rides, as before. Reversible: drop `hostStartKey` in `transcript.ts`.
- Decided by the PC2 builder, 2026-12-07, lightly held: such a message absorbed into a running turn still rides with
  that turn, and a notification written to the transcript only (no `turnOrigin`, no hook) rides too. Why: the first
  carries the running turn's prompt and gets no turn of its own; the second starts no turn, and as a start it would
  refuse what follows it in an on folder.
- Decided by the PC2 builder, 2026-12-07, lightly held (revised in the fix round of #974): a marker binds to the first
  prompt at or after `from` with its own key, passing over prompts with other words only when they carry a send time
  (one without ends the search, as in PC1; one with is passed over however late, since a queue can wait longer than
  the window), and vouches only if sent no later than 5 s after it (`PROMPT_MARK_WINDOW_MS`); after passing any
  prompt over, a match with no send time vouches nothing. A send time is `sentAtMs`, else a typed prompt's own stamp. A slash command's echo is
  stamped after every prompt hook finishes (measured: +6.0 s behind a 6 s sibling hook), so it gets no send time
  rather than a wider window. Why: a queued prompt's hook fires when it is typed, so a host start can land between its
  marker and its entry and must not take the marker; and a stale marker must not reach a later copy of its words.
  Window refusals are counted apart (`refusedLate`). The hook's `prompt_id` is not used: a queued or absorbed
  prompt's hook carries the running turn's id.
- Decided by the PC2 builder, 2026-12-07, lightly held: the pause note rides only a Stop ask, the first one after the
  refusal, and waits for one; it is not said on its own. Its evidence is a refused prompt sent before the folder's
  current on-setting began (the registry's `since`) with no marker of its own beside it, so a `!` line or a
  mismatched key typed while on says nothing, even after an explicit `--on`; a folder on through a parent set long
  ago says nothing either. Paused is decided by send time against the resume, so a paused retype refused as late still
  raises the note and counts as paused, not late. A second pause before any ask widens the note (over-asking is
  intended); SessionEnd drops it.
