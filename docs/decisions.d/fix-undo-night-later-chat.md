### Decided by the hosted leftovers builder, 2026-12-23, lightly held (undoing a night without its id)

- The `undo` phase needed the dream's id from its first version (#450); the PR, the contract and the notes give no
  reason. The id did keep two things safe: which night was meant, and a repeated call. The first is kept by naming
  the night's date in the answer, and by undoing no night when a memory was deleted since. The second is kept for
  10 minutes: there is no redo, so an undo with no id that soon after another takes back no night and names the one before.
- A delete counts when this conversation was shown the memory, or for 15 minutes in any conversation, because what a
  conversation was shown is lost when the server restarts.
