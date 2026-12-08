- **A pause now also holds for what Claude Code starts on its own.** A subagent's hand-back, a
  message from another session, a background task's notice or a scheduled `/loop` run that
  arrived while memory was paused, after an on turn, was saved with that turn and could be found
  by search. Now it is passed over with Claude's reply to it, as a prompt you type while paused
  is. The same ones arriving while memory is on are kept as before. In Claude Code.
- **After you resume, Claude is asked to leave the paused part out.** The first time Counterparts
  asks Claude to write up the session after a resume, it says memory was paused for part of it,
  with the times, and to leave out what was said then. Claude can still see those turns on
  screen, so this is a request, not a guarantee; what is saved automatically already leaves
  them out. In Claude Code and Codex.
- **What a pause still lets through.** A background task's notice that Claude Code only writes
  to the transcript (it starts no turn) is still saved with the turn before it, and a pause and
  resume both inside one running turn don't hold for what was typed in between.
- **A repeated "yes" typed while paused can no longer slip through.** A prompt's marker now
  vouches only for a prompt sent within a few seconds of it, so one whose own prompt never
  reached the transcript can't vouch for the same words typed again later. In Claude Code, for typed prompts.
