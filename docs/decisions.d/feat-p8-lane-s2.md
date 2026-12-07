### Decided by the P8 lane S2 builder, 2026-12-07, lightly held (transcript search safety)

- Decided by the P8 lane S2 builder, 2026-12-07, lightly held: the record of "memory was on for this turn" is the span
  buffer's turn-end boundaries (`boundaries.jsonl`). Why: the scope registry keeps only each folder's current mode, so
  there is no pause-window record to reuse; boundaries are written by the Stop hook only while the folder is on, are
  never struck, and outlive any cleanup period (per-prompt store events are pruned on a short window). A stretch of
  Claude Code's file (one prompt to the next) is indexed only with a boundary inside it. Cost: a turn whose Stop never
  fired (a crash, a failed hook) is not indexed; the last turn waits for its Stop.
- Decided by the P8 lane S2 builder, 2026-12-07, lightly held: only `stop` boundaries count, and a stretch keeps only
  what came at or before its last Stop; an interrupted stretch (no Stop) is not indexed. Why: "never" for paused turns;
  a session end, a compaction or a merge into the next turn could each carry a paused stretch in. Cost: words of an
  interrupted turn are not searchable.
- Decided by the P8 lane S2 builder, 2026-12-07, lightly held: the stretch that straddles a resume (prompt typed while
  paused, folder turned on before its Stop) is kept. Why: per-turn evidence can't split it, and it is the turn in
  which the person turned memory back on.
- Decided by the P8 lane S2 builder, 2026-12-07, lightly held: a copy that doesn't read Claude Code's transcripts (the
  plugin, switched off, not yet told) doesn't read its settings either; the delete command in a plugin copy states
  the cleanup rule without the number. A bare "key" redacts only a key-shaped value (no `/`, a long letter-and-digit
  run), so paths and identifiers after the word stay in memory.
- Decided by the P8 lane S2 builder, 2026-12-07, lightly held: "this folder" is the project: a git repository's root,
  subfolders and worktrees (by the `.git` file and `commondir`, plain file reads, cached per process; a removed
  `.claude/worktrees/<name>` by its path). A folder in no repository is matched exactly. The home folder is only
  itself, even when it is a dotfiles repository, and never gathers folders under it.
- Decided by the P8 lane S2 builder, 2026-12-07, lightly held: `promptSource: "sdk"` with no origin reads "user turn
  (unverified)", not "you said" (a script may send it); messages from another session or agent are kept and labelled,
  not dropped; `who: "owner"` excludes pastes and agents' messages.
- Decided by the P8 lane S2 builder, 2026-12-07, lightly held: card numbers and SSNs are redacted in the transcript
  index only, not by memory's shared gate (`redactSecrets`); the widened key and token phrasings are in the shared
  gate, as lane S's were. Why: a new family in the shared gate changes what every memory write keeps, a wider call.
- Decided by the P8 lane S2 builder, 2026-12-07, lightly held: the cleanup period is read from managed settings, then
  the user's `settings.json` (`$CLAUDE_CONFIG_DIR` honoured), else Claude Code's default of 30; a project's own
  settings are not read. `transcripts.maxDays` is removed (no day count of ours, Mike 12-07). A session ages out whole
  by its last write, as Claude Code's cleanup deletes whole files.
