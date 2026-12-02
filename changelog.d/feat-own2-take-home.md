- **Take your hosted memory home in one command: `counterparts import <file>`.** Give it the file
  Counterparts Online's "Download my memory" saves, and it becomes this install's memory: the memory in
  use (and its backups folder) is set aside beside itself under a dated name, never deleted, the file goes
  in its place private to you, and the word index is built so questions find things at once. It prints
  how many memories came in, where the old one went and how to go back (`counterparts start-fresh --undo`),
  and a step that fails after the first rename puts everything back by itself. It asks you
  to type yes (`--yes` from a script), refuses a damaged download, and refuses while a session, the memory
  tools or a dashboard serving the memory has it open, or while a dashboard or background run that may be on
  it is running, unless you pass `--nothing-is-open`. The file is opened and upgraded in a copy before
  anything moves, and a run that stops part way leaves a note beside the memory that the next run and
  `start-fresh --undo` read; a file from an older version is
  upgraded, and one from a newer version is refused with the update to run. With no install yet it puts
  the memory where `counterparts install` finds and keeps it. The account page's download now names the
  command and links the manual's steps, and the manual's "Taking your hosted memory home" is rewritten
  around it, with the by-hand way kept.
- **A memory written by a newer Counterparts is said in words.** `counterparts doctor`, `ask`, `status`
  and the rest printed `SCHEMA_AHEAD` and a line of JSON; they now say a newer version wrote this memory
  and give the update command.
