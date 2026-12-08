### Decided by the PC2 builder, 2026-12-07, lightly held (the pause gaps PC1 left)

- Decided by the PC2 builder, 2026-12-07, lightly held: a turn the host starts on its own while the session is idle
  (`promptSource: "system"` with a `turnOrigin` other than `human`: a hand-back, another session's message, a task
  notification, a cron fire) is a prompt start that needs its own on-marker. Why: UserPromptSubmit fires for each of
  them (measured on Claude Code 2.1.339), so the marker is the same evidence a typed prompt has, and no hand-back in an
  on folder is lost. Kinds not measured (an `auto-continuation`) are starts too, refused unless a marker vouches.
  Reversible: drop `hostStartKey` in `transcript.ts`.
- Decided by the PC2 builder, 2026-12-07, lightly held: such a message absorbed into a running turn still rides with
  that turn, and a notification written to the transcript only (no `turnOrigin`, no hook) rides too. Why: the first
  carries the running turn's prompt and gets no turn of its own; the second starts no turn, and as a start it would
  refuse what follows it in an on folder.
- Decided by the PC2 builder, 2026-12-07, lightly held: a marker binds to the first prompt at or after its `from` with
  its own key, sent no later than 5 s after it (`PROMPT_MARK_WINDOW_MS`; `sentAtMs`, else the entry's stamp, and no
  window for a queued prompt without `sentAtMs`). Why: the measured spread is −246 ms to +22 ms; a queued prompt's
  hook fires when it is typed, so a host start can land between its marker and its entry and must not take the
  marker. The hook's `prompt_id` is not used: a queued or absorbed prompt's hook carries the running turn's id.
- Decided by the PC2 builder, 2026-12-07, lightly held: the pause note rides only a Stop ask, the first one after the
  refusal, and waits for one; it is not said on its own. Its evidence is a refused prompt sent before the folder's
  current on-setting began (the registry's `since`), so a `!` line or a mismatched key in an on folder says nothing,
  and a folder on through a parent set long ago says nothing either.
