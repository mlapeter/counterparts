### Decided by the hosted leftovers builder, 2026-12-23, lightly held (undoing a night without its id)

- The `undo` phase needed the dream's id from its first version (#450); the PR, the contract and the notes give no
  reason. The id did keep two things safe: which night was meant, and a repeated call. There is no redo, so both are
  kept by never guessing: with no id it is the last finished night or none, never the one before it, however long ago
  that last one was undone, and none while a night is running or a newer one stopped half-way with changes standing. The answer names the other night, by date and id.
- A delete counts when this conversation was shown the memory, or for 15 minutes in any conversation, because what a
  conversation was shown is lost when the server restarts.
