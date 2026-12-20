- **One thing told twice is linked, never merged.** When a session passes on what another session
  wrote, it can send `relayedFrom` with the original memory's id (on `remember` or a `session_end`
  entry; not offered on claude.ai). The new memory records where it came from and which session
  relayed it. When it tells the same thing, the two are linked "same as" as they are written; when
  it differs (another day, a number, a word that turns it), it is a correction or a later state,
  not a relay: it is kept with where it came from, left unlinked, said beside the memory, and the
  usual "may be out of date" checks still run. Each night also links copies it finds among the
  day's new memories (no model call; a judge stays off). Both memories are kept. Asking for facts
  shows them next to each other, each marked "same as", and the per-turn recall shows both too.
  One folds under the other ("also heard via") only when its words are the same words in the same
  order, with the same title, speaker, status, dates, kind and folder; the original stays on top.
  A read by id names the memory it is the same as. Two items one session writes in the same moment
  are never linked. No store-format change.
- **Hosted keeps "same as" links off for now.** On hosted, no store's night links copies and a
  relay lays no link (it still records where it came from), unless the operator sets
  `HOSTED_SAME_LINKS=1`. Local installs have them on.
