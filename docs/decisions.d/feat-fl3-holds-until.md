### Decided by the FL3 builder, 2026-12-16, lightly held (a rule or fact that holds until something)

- The fluid-memory proposal's part E and its verification note ("let a rule or fact memory carry
  `holdsUntil`, parsed like `settlesWhen`"). Mike, 12-15: "simple and elegant, lightly held".
- **No new tool field: `settlesWhen` is reused.** Sent without `unresolved: true` it used to be dropped.
  With the switch on it is kept as `meta.holdsUntil`. A `holdsUntil` field would have changed
  `tools/list` and claude.ai's words while the connector is under directory review. `tools/list` is
  byte-identical on every host (claude.ai 30,849 B before and after; the drift guard is unchanged).
  The cost is discoverability: the field still reads "With unresolved: what would settle it", so
  few writers will send it bare. Teaching it (the field's words, `docs/manual.md`'s Fields section,
  the Stop ask) is the step that comes with turning it on.
- **Its own meta key, not `settlesWhen`.** Readers treat any `settlesWhen` as an open item
  (`prospective/index.ts`, `self/identity.ts`), so a rule must not carry one.
- **The switch is `remember.HOLDS_UNTIL`, off.** The design said nothing about a default, and the
  builder's brief said off in that case. The harness can turn it on (`--set remember.HOLDS_UNTIL=true`).
  Live, turning it on is a one-line change. Off, a sent phrase is dropped exactly as before, and
  nothing new is shown, offered or counted. A `holdsUntil` stored while it was on is still shown on
  recall's line, since it is what the memory says.
- **Version and PR conditions reuse the close hint's matcher.** `close-hint.ts#triggerMet` is now
  shared by an open item's `settlesWhen` and a rule's `holdsUntil`, with the same fences. The answer
  lists them apart (`mayNoLongerHold`) because the action differs: revise a rule, close an item.
  Nothing lapses on its own.
- **A date is read the way `eventDate` is read.** The phrase, whole or after one until/till/through/by,
  through `time.ts#parseCalendarDate`, becomes the `eventDate` when none was sent: a quiet reminder,
  or plain if `remind: "plain"` was sent. Words ("next Friday") and a date inside a sentence are not
  read. That keeps the repo's rule that nothing reads prose for a date.
- **Free text goes to the night, through `close`.** The reflection is offered at most 6 (`holdsOpen`).
  An id it puts in its existing `close` list is marked "may have happened" on one store meta row,
  and recall's line says so. No new reflect field (that would be a `tools/list` change). Nothing on
  the memory changes, and a marked rule is not offered again.
- **The read has no index** (`Store#holdsUntilHeads`, a `meta LIKE` over live rows, on `memories_birth`). On a
  read-only copy of the owner's store (16,001 live rows, 12-16) it took 12.9 ms p50 and 15.2 ms max. It runs only for
  a write whose headline says a version or PR was done, with the switch on (the close hint saw 8 such writes in 9
  days), and once a night. A partial index would be a schema change (batch store-format changes), so none was added.
- **A revision does not carry `holdsUntil` over**, unlike a thread's `settlesWhen`: the revision
  that says the condition happened must not inherit it. A revision that only rewords a rule has to
  send it again.
- **Not gated on kind.** There is no `rule` kind, so any memory that isn't open may carry it.
- **A writer who forgot `unresolved: true`** now gets a holds-until rather than a silent drop. The
  answer says so (`holdsUntilNote`: "If it is open, update it with unresolved: true"). Today's drops
  are not recorded per field, so a store replay could not count how often this happens. The
  CHECK-AFTER read counts it after turn-on.
