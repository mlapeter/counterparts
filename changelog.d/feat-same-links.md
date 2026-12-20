- **One thing told twice is linked, never merged.** When a session writes what another session
  passed on, it can send `relayedFrom` with the original memory's id (on `remember` or a
  `session_end` entry; not offered on claude.ai). The new memory records where it came from and
  which session relayed it, and the two are linked "same as" as they are written. Each night also
  links copies it finds among the day's new memories (no model call; a judge stays off). Both
  memories are kept. Asking for facts shows them next to each other, each marked "same as". One
  folds under the other ("also heard via") only when its words are the same words in the same
  order, with the same title, speaker, status and date. A read by id names the memory it is the
  same as. Two items one session writes in the same moment are never linked. No store-format change.
