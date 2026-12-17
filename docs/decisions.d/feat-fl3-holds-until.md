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
  builder's brief said off in that case. The harness can turn it on (`--set remember.HOLDS_UNTIL=true`, checked
  with `applySettings`).
  Live, turning it on is a one-line change. Off, a sent phrase is dropped exactly as before, and
  nothing new is shown, offered or counted. A `holdsUntil` stored while it was on is still shown on
  recall's line, since it is what the memory says.
- **Version and PR conditions reuse the close hint's matcher.** `close-hint.ts#triggerMet` is now
  shared by an open item's `settlesWhen` and a rule's `holdsUntil`, with the same fences. The answer
  lists them apart (`mayNoLongerHold`) because the action differs: revise a rule, close an item.
  Nothing lapses on its own.
- **A date is read the way an `eventDate` in words is read, at the door.** The phrase, whole or after one
  until/till/through/by, read by `time.ts#readLooseDate` (leaning ahead: "2027-01-15", "next Friday", "late
  October"), is sent on as the `eventDate` by the MCP cleaning (`server-args.ts#readHoldsDate`) when none was sent,
  it is not past, the write is not open or `done`, and it doesn't revise an open item. It is said back (`readAs`, the usual `reminder` echo), and every date door (date hint, same
  dated, still dated) sees it as sent. It is quiet, or plain if `remind: "plain"` was sent. A date inside a
  sentence is not read, so this keeps the rule that nothing reads prose for a date. Not for a revision of an open
  item: UR1 carries the thread on, and its phrase stays a trigger. A past date only stays as the phrase.
- **A dated rule is held from fading until its date (F9, review of #1022).** A derived `eventDate` is an
  `eventDate` like any other, so physics holds the memory against decay until the date passes
  (`prospective/CONTRACT.md`: "decay IS exempted before arrival"), and the salience floor doesn't apply.
  That suits a rule whose condition is a date, but it is a side effect: a long "until 2028" keeps the rule
  alive that long.
- **What the review of #1022 fixed before this can be turned on.** F1: `unresolved` sent as a word ("true")
  is read as open before the date leg runs. F2: a revision is checked for an open item the way
  `carryThread` follows the thread (`openThreadOf`). F3: the night neither offers nor marks a rule a later
  revision settled over (`headOf`). F4: a write that closes an open item, or is `done`, keeps no
  `holdsUntil`. F5: the close hint's tie order is restored, so with the switch off its behaviour, telemetry
  included, is byte-identical. F6: a date phrase that was past, or beside a sent `eventDate`, is said in
  `readAs`. F7: recall shows the day a date in words named, read against the day the rule was written (the
  door read it the same way), so no second field is stored.
- **Left as notes.** The night's marks keep the newest 200 (`HOLDS_ENDED_MAX`), so an older mark can drop
  off and its rule be offered again. The holds read has no index (see above).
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
