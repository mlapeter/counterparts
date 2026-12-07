- **Transcript search keeps to what you let memory have.** A turn you typed while memory was paused, or in a folder
  that is off or observer, is never found by a search, including after you resume; a folder set to observer later
  stops being answered at once. A search now sees its whole project: a git repository's root, its subfolders and its
  worktrees find each other's sessions; a session started in your home folder sees only home.
- **Who said it, more honestly.** Hits say "you said" when Claude Code marks the prompt as typed, label pastes and
  messages from other sessions or agents as such (never as your words), and keep a question of yours that names a hook.
- **More secrets kept out.** Keys and tokens given as "here's the key …", "use … as the API key", "the secret for
  stripe is …" or `key=…`, card numbers and US Social Security numbers are redacted in the search copy.
- **Kept as long as Claude Code keeps it.** The search copy follows Claude Code's own cleanup setting
  (`cleanupPeriodDays`, 30 days unless you changed it) instead of a fixed 90 days. `counterparts delete
  conversation-text` now says that Claude Code's own transcripts still hold the words, and for how long.
