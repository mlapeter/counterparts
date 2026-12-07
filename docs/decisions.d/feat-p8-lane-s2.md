### Decided by the P8 lane S2 builder, 2026-12-07, lightly held (transcript search safety)

- Decided by the P8 lane S2 builder, 2026-12-07, lightly held: the record of "memory was on for this turn" is the span
  buffer's turn-end boundaries (`boundaries.jsonl`). Why: the scope registry keeps only each folder's current mode, so
  there is no pause-window record to reuse; boundaries are written by the Stop hook only while the folder is on, are
  never struck, and outlive any cleanup period (per-prompt store events are pruned on a short window). A stretch of
  Claude Code's file (one prompt to the next) is indexed only with a boundary inside it. Cost: a turn whose Stop never
  fired (a crash, a failed hook) is not indexed; the last turn waits for its Stop. **Superseded by lane S3
  (2026-12-07):** PC1's on-markers are the record; boundaries still fence which sessions are read.
- Decided by the P8 lane S2 builder, 2026-12-07, lightly held: only `stop` boundaries count, and a stretch keeps only
  what came at or before its last Stop; an interrupted stretch (no Stop) is not indexed. Why: "never" for paused turns;
  a session end, a compaction or a merge into the next turn could each carry a paused stretch in. Cost: words of an
  interrupted turn are not searchable. **Superseded by lane S3:** no Stop is needed; an interrupted turn typed while
  on is kept, as capture keeps it.
- Decided by Mike, 2026-12-07: a prompt typed while paused is refused whenever its Stop lands (the straddle). **Done
  in lane S3:** the reader keeps a stretch only when PC1's on-marker vouches for its prompt.
- Decided by the P8 lane S2 builder in the fix round of #965, 2026-12-07, lightly held: every user entry that makes the
  model answer starts a stretch (the person's prompt, another agent's message, a task notification), a slice's last
  stretch keeps nothing until the end of the file, and a session Claude Code's file holds is never answered from its
  spans. A stopgap until PC1's marker. **Superseded by lane S3:** stretches are capture's (typed prompt to typed
  prompt); another agent's message or a task notification rides the stretch before it, as in capture. The
  never-from-spans rule stands.
- Decided by the P8 lane S2 builder in the fix round of #965, 2026-12-07, lightly held: a bare "key" redacts only one
  unbroken run of letters and digits that holds a long letter-and-digit run and is not a git hash, and the
  value-first form ("X is the key") only when the name ends its clause. Paths, branches, ids and commit hashes
  around the word stay in memory; a session token stays redacted.
- Decided by the P8 lane S2 builder, 2026-12-07, lightly held: "this folder" is the project: a git repository's root,
  subfolders and worktrees (by the `.git` file and `commondir`, plain file reads, cached per process; a removed
  `.claude/worktrees/<name>` by its path). A folder in no repository is matched exactly. The home folder is only
  itself, even when it is a dotfiles repository, and never gathers folders under it.
- Decided by the P8 lane S2 builder with the census of 12-07, lightly held: "from you" only for `origin.kind: "human"`
  (and a mid-turn prompt read by capture's `queuedPromptOf`); anything with no origin is "user turn (unverified)";
  long turns read "pasted, or long enough to be"; messages from another session or agent are kept, labelled, and
  split out of a person's turn as their own part; `who: "owner"` excludes pastes and agents' messages.
- Decided by the P8 lane S2 builder, 2026-12-07, lightly held: card numbers and SSNs are redacted in the transcript
  index only, not by memory's shared gate (`redactSecrets`); the widened key and token phrasings are in the shared
  gate, as lane S's were. Why: a new family in the shared gate changes what every memory write keeps, a wider call.
- Decided in the fix round of #965, 2026-12-07: retention is the file rule alone. A Claude Code session's rows go when
  its file does; none of Claude Code's settings are read (managed, user, project, local, Desktop all covered, none
  parsed). `transcripts.maxDays` is removed (no day count of ours, Mike 12-07). The delete command names no number.
