# `prospective/` — CONTRACT

*This contract guides the work; it doesn't limit it. Anything here, RESOLVED items included, can be raised for discussion at any time and revised when there's a better way (constitution line 13).*

## 1. Purpose

Know that the remembered future has arrived, and be *inclined* rather than *reminded*.

## 2. Brain analog

Time-based prospective memory — the intention that resurfaces on its own when the moment
comes, rather than a queue you check. **Named deviation** (constitution line 12): human
prospective memory fails toward *forgetting*; this fails toward *tact* — a system that
surfaces every stored commitment at first retrievability is a task queue wearing memory's
clothes. **Hold debts, lose deadlines.**

## 3. Keeps

- **The tact principle, which is the spec.** [v1] behavioral-spec §12 — the question for
  every fire is *is this the moment it MEANS something, or merely the first moment it's
  retrievable?*
- **Arrival is a cue, not a command. There is no bypass lane.** [v1] §12 G1 — the calendar
  turning to June is treated exactly like the user saying "Portland": one more cue into the
  same activation → gate → tier competition, under the same floors, refractory, dedup, and
  footnote-first tiering as everything else.
  **One named exception, by the owner's decision (2026-09-25/26, a working default, not a
  rule): a PLAIN item.** When the author of a dated memory marks it `remind: "plain"` —
  because the person said "don't let me forget", or it is a real deadline — it is *also*
  said outright on its day: one line to the person (the host's terminal) and the same line
  to the model, at most once per beat (a day item on its day; a month or range the first
  day it is seen open and again on its last day). A day item whose day passed untold — no
  session that day, or none with room for the line — is told once, late, at the first
  session inside its grace, saying which day it was for ("This was for Mon 12 Oct 2026: …";
  2026-10-11, review 07 C4, decided by the group-5 builder, lightly held). It shares the
  day's latch, so it is never told twice, and never after the grace; a memory written
  after its day was never missed and gets none. That is a bypass lane on purpose, and it
  is bounded like one: no salience floor (it was asked for), but never under observer,
  never for an archived, superseded, removed or journal row, never for a year, and never
  twice for the same beat (`Prospective.plainDue` / `claimPlain`), and a beat is claimed
  only by a host about to show it (the Claude Code hooks claim after the envelope is known
  to carry the line, 2026-09-26 review). Quiet — the default —
  is everything above, unchanged. A plain item told today is not also offered as a quiet
  cue that day (`told-plainly-today`), and once its LAST beat is told (the day; a month's
  or range's last day) it leaves the wake's horizon lane for the rest of its grace
  (2026-09-29): it was said, and "Arriving:" would say it again as still to come. A day
  item stays listed through its own day (2026-10-12, lightly held): the turn that was told
  may be one nobody read. With the wake's shape on, a later wake that day lists it as a
  count, "N due today, shown earlier", behind `recall "coming up"` (RF1, 2026-11-04,
  `plainToldOn`): only when its latch is dated today AND names a session the host's
  registry says started today with a person's entrypoint, and never in a compaction's
  wake. So the delivery that told it is a wake or a turn of today's, and a beat told in
  last night's session after midnight leaves it whole in every wake that day. The lane applies none of the cue's fire brakes — the cap, once a
  day, once a session, told today (2026-10-12): those ration footnotes, not dates. Past
  its day a QUIET item keeps them (2026-10-12, lightly held), so one cued out in its lead
  days leaves after its day rather than riding the grace week as "was due". A plain
  item is not told, nor marked told, at a turn no person started — a subagent's
  hand-back, a task notification, a peer session's message (2026-10-12, the Claude Code
  adapter's prompt hook) — nor at a session start no person made: a compaction, or the
  headless nightly run's child (2026-10-12, `hooks.ts#watchedAtStart`): it waits for the
  next prompt a person types. The nightly run's prompt, and a prompt the host started, is handed no temporal cue at all
  (`recallForTurn`'s `noCues`), so it spends none of the day's fires. The
  telling marks the wake behind (`told`, 2026-10-09), so a wake composed before it is
  re-rendered at the next turn-end rather than the next day. It
  still arrives as a cue, so recall still finds it.
- **A date can repeat, by the owner's design (2026-10-09, a working default, held
  lightly).** A dated memory may carry `recurring: daily | weekly | monthly | yearly`,
  anchored on its event date and kept in its meta beside `remind` (no schema bump): a
  birthday stored as `1990-05-14` with `yearly` comes back every May 14. Each
  OCCURRENCE is its own window, keyed by its own date (`d:2027-05-14`), so everything
  above that is per window — the fire cap, once per lived day, the plain beat, the
  referenced stop, and what a revision's `lineage` counts — is per occurrence: told once
  each May 14, never once ever, never twice. Two occurrences are never open together: an
  occurrence's window opens no earlier than the day after the last one and closes the day
  before the next one opens (the coming lead wins over the last grace), so a daily date's
  window is its day and a weekly one runs from three days before to three days after.
  A daily one takes no wake line (review of #339): it is every day, not arriving, and a
  wake rendered the evening before would date it yesterday. Only a DAY repeats; a month, a range or a year with `recurring` is refused at the door.
  **A repeat is kept alive by coming round** (owner decision 2026-10-09, held lightly):
  the first DELIVERY of each occurrence — a quiet fire the gate admitted, or a plain line
  the host claimed — counts as one use of the memory (`surfaced`, no return), credited by
  the composition root through the store's reinforce seam; this module answers only
  whether the occurrence is still undelivered (`occurrenceUndelivered`). Never for a
  one-off date or a dropped repeat. And physics' prune refuses a live repeat by name
  (`recurring`), because one use a year does not outlast a yearly gap. Fading is
  unchanged for recall and display, but **a live repeat is not refused `faded`** (review
  of #341, the one carve-out from G10 below): a quiet yearly at the default salience has
  faded by its second date, and "so they stay alive" means each occurrence is delivered by
  its own remind rules (NOTES §16).
  **One occurrence can be done** (Mike's go 2026-10-20, an experiment, lightly held): a
  write that `updates` a repeating reminder with `status: done` and no date closes the
  occurrence open that day (`Prospective#closeOccurrence`, the window referenced with
  `why: done`) — no quiet cue, no "Arriving:" line, and no plain line even before it was
  told (`plainDue` skips a referenced window) — while the memory keeps its date, its repeat
  and its standing (no settle; the close counts as the occurrence's delivery when nothing
  had delivered it). The next occurrence comes back as ever. Ending the repeat is still
  `eventDate: null` or `recurring: null` (NOTES §21), which the tools publish as `"none"`
  since GM2 (2026-12-03; `server-args.ts#readNoneWords` reads it as null).
  **A date that leaves a memory stays on record** (2026-12-26): moved, cancelled or done, it
  leaves `event_date`, so nothing fires, lists or filters by it, and `meta.reminderWas` keeps
  the date, what became of it and the memory that said so, for good. `recall` by id says it;
  nothing that schedules reads it. An undone settle takes its record back.
  **One occurrence can be moved** (2026-12-04, lightly held): a write that `updates` a
  repeating reminder with a new DAY off its rule and no `recurring` sent moves one
  occurrence, not the series — the occurrence of the series nearest the new day, never one
  already gone by (`Prospective#movedOccurrence`). A day ON the rule (the anchor resent, or
  any day it comes round on) is an ordinary revision. The one-off carries
  `meta.occurrenceOf` (the reminder and the occurrence), so a later write at the reminder's
  id reaches it: a second move of that time replaces it, a `done` closes it, and a series
  moved or ended takes the ones still ahead with it; the occurrence's own day sent back reopens
  it and retires the one-off; a revision of the one-off keeps the tie. That occurrence is closed as a done one is
  (`closeMovedOccurrence`, the window referenced with `why: moved`); the written memory is
  a one-off on the new day, under a one-off's brakes; the reminder keeps its anchor, its
  repeat and its standing. **The series still moves** when `recurring` is restated beside
  the new date (the same word or another): the reminder is carried and re-anchored there,
  as every revision of a date was before. A month or a range sent at a repeat is as before
  (the repeat drops, said).
  Two calendar rules, counted from the anchor every time so nothing drifts: **monthly on
  the 29th, 30th or 31st falls on the last day of a month too short to have it** (Jan 31
  → Feb 28, or 29 → Mar 31 → Apr 30), and **yearly on Feb 29 falls on Feb 28 in a common
  year**. Out, loose first: every other week, "the first Monday", and anything finer
  than a day.
- **Prospectivity is DERIVED, never stored.** [v1] §12 G2 — eligibility is a predicate over
  the event date, the encode date, salience, and flags, so the property expires by itself
  when the window passes: no cleanup pass, no second source of truth, nothing for decay to
  special-case. Afterwards it is simply an ordinary dated memory.
- **Eligibility excludes what can never tactfully arrive**: task-state (structurally),
  archived memories, skill memories, undated "someday" references, year-only precision,
  and — a v2 addition, 2026-09-04 — **the journal**. A chapter's content date is the day
  it was LIVED, so "arriving" is a category error about it and no label repairs that; the
  refusal is `DerivableMemory.journal` in the predicate rather than at any one of
  `derive`'s seven call sites. Found by adversarial review when a dated chapter rendered
  in the wake's horizon lane as a thing about to happen.
  **A missing encode date fails conservatively.** [v1] §12 G3.
  **An explicit date is its own importance signal** (owner decision 2026-09-26, a working
  default): a memory whose author wrote its `eventDate` is exempt from the salience floor,
  which now gates only a date a caller extracted. *(Since 2026-10-10 decay IS exempted
  before arrival — G10 below is reversed: physics holds a pending date, and `faded` refuses
  only after the window.)* Archived, skill and journal still refuse.
  **A done memory dated today or earlier is refused `done`** (SO1 step 2, 2026-11-07,
  lightly held): `status: done`, not repeating, and every window's last day on or before
  the day asked about (a done dated today has happened, coordinator 11-07). Its date says
  when it happened, so it neither arrives (cue, wake lane, Coming up, due today) nor counts
  overdue, and `plainDue` tells it neither on its day nor late. Read off the row at derive
  time, so older rows need no migration. A repeat is exempt (a done there closes one
  occurrence, `closeOccurrence`); a done whose date ends after today is left alone.
- **Precision is carried by the date's own format**, never rounded, and the ramp differs by
  precision — a stated month *means* early month more than the 29th. [v1] §12 G4. Since
  2026-09-26 there are four shapes (`core/time.ts`): a day, a month, a year (no window), and
  a RANGE `a..b` — the author saying exactly which days, so it is at full intensity for the
  whole span. The date is the `memories.event_date` column (schema v7), written by `note`
  and `session_end` as an explicit field; nothing in this module or upstream of it reads a
  date out of prose.
- **A temporal cue alone reaches the footnote tier at most.** [v1] §12 G5.
- **Once-ness has four independent brakes**: one ambient fire per occasion per lived day;
  a cap per window; session dedup; and — decisive — **once the assistant is observed to
  have used the memory, zero further fires this window.** *Remembering completes by being
  lived, not by acknowledgment UI.* [v1] §12 G6. "Observed" is the session's own word
  since 2026-10-11 (review 07 C3, wired by the group-5 builder, lightly held): a dated
  memory it names in `drewOn` — shown this session, and it shaped what was done — stops
  its open window (`Prospective#actedOn`). A plain one keeps its day: until its last beat
  is told, drawing on it beforehand does not silence the telling or its place under
  "Arriving:". Revising the memory to drop or move its date remains the other stop.
- **Crisis deference.** [v1] §12 G7 — arrival cues are suppressed during a refractory
  period, and the horizon beat is suppressed wholesale after a high-affect previous
  session. A window is days wide; deferring past someone's hard week costs nothing. *A
  friend doesn't pivot from the ashes to "so, June!"*
- **A rescheduled plan is correctable through a gated compare-and-swap** — the correction
  names the exact current value, carries a reason, and archives the old. [v1] §12 G8.
- **The firing key is the window itself**, which buys two properties free: a clock repair
  can never re-arm an already-fired window, and a reschedule opens a fresh window that owes
  nothing to the old one's spent budget. [v1] §12 G9.
- ~~No decay exemption before arrival.~~ [v1] §12 G10 — **REVERSED 2026-10-10** (Group 1,
  review 07 C1; decided by b2+f8, lightly held; on the rules audit, and first on Mike's
  "Decisions to review" because it may revise his 2026-09-26 note). Under the power-law
  curve a quiet reminder set a month out would have decayed and been refused `faded` before
  its day; people hold pending intentions. Physics now HOLDS a dated memory at t = 0 while
  its window is ahead (its date plus `GRACE_DAYS`, physics' `HOLD_GRACE_DAYS`) — computed at
  the store's read seam, no column, no use credited — and a repeating date through each
  occurrence's window (lead to grace; between windows it fades, as decided 2026-10-09); after the
  window closes it is on its own curve from its own anchor, as if never held (2026-10-11).
  `faded` refuses only a memory whose hold is not pending.
  The 2026-10-09 carve-out for repeats stands.
- **Firing state is not canonical memory**, and the write budget is set by that cost:
  losing it risks one extra polite mention, never a memory, so contended writers skip the
  update loudly rather than stall a host-facing path. [v1] §12 G12.
- **Three dates, kept distinct** — when it happened, when it was learned, which lived day
  it was born on. [v1] §4.2. A July-4 event encoded July-6 must not be invisible to
  as-of-July-5 reasoning, and eligibility reads all three.
- **The mechanism earned its place by human rating**, not by argument: 23 of 23 fires rated
  apt by the owner. [v1] earned-mechanism #21 — the journal's cleanest human-graded result.
  **A closed folder's work is held back from the lines above a wake** (2026-10-30, `Counterpart#plainHeldBack`): not
  offered to the delivery, so nothing claims it, and not handed over as a quiet cue either. Told after its folder turns
  on: on its day, or as its late beat inside the grace. No folder, or marked me, us, owner or world: told, whatever the folder.
  **Another folder's is held back too** (SO1 step 3, 2026-11-07, `Counterpart#plainAway`): a reminder written in an open
  folder that isn't the reader's (nor joined to it as one project), work or marked world, waits for its own folder's
  first wake that day, unclaimed, so that wake tells it whole. Marked me, us or owner, or with no folder: told
  everywhere. A reader with no folder (a claude.ai chat) is told only the personal ones.
  **The fallback, so a real deadline can't go silent** (fix round of #780, `Counterpart#plainCrossing`): one held back
  this way that went unsaid through its window (no beat told; a late beat counts only if told) crosses ONCE,
  `PLAIN_CROSS_AFTER_LIVED_DAYS` (2) lived days past its last day, with its folder named ("garden: title, due …").
  Only at a person's session start, or a wake tool call the host says a person is at (`CLAUDE_CODE_SESSION_ATTENDED`),
  in a folder: never per prompt, never into a chat with no folder. A lived day is a calendar day a session start's
  presence row (`adapter.wake.injected`, interactive) names, the one source doctor reads too (`adapters/presence.ts`).
  Its latch is its own row (`prospective.plain.crossed`, once per memory and window across every folder), not a beat;
  once crossed, its own folder's late beat doesn't say it again. Not a closed folder's, not a repeating one, not one
  marked done or that already happened, not one of my own checks (CHECK-AFTER, "Check due", "Check ~", "Experiment
  check" in its title or settles-when: those wait for their folder), not one more than `PLAIN_CROSS_LOOKBACK_DAYS` (30)
  past its last day. A day with nothing unsaid is memoised (`prospective.cross.none`), so later starts that day cost one
  meta read. Doctor reads one due while its folder had no session as info, and as a miss only once the day it should
  have crossed has passed with a session and it still wasn't said.

## 4. Drops / simplifies

- **The hand-serialized prospective ledger file is gone.** Firing state lives as rows in
  the operational database (owner rescope 1, settled). v1's `mutateProspectiveLedger` had
  three unsynchronized writers — a hook, a pre-spawn boundary call, and a lock-holding
  horizon computation — each serializing the whole map, so a stale writer clobbered
  unrelated entries too (scar §2.1). Transactions close the class.
- **Recurrence was absent until 2026-10-09.** [v1's recorded punt, kept until then]
  "Annual re-arm is scheduling physics, and scheduling physics is where task-queue
  behavior creeps back in." The owner lifted it (§3): a repeating date re-arms nothing
  and stores nothing new — each occurrence is DERIVED from the anchor at read time, under
  every brake a one-off date has. The risk the punt named is still the one to watch.
- **v1's knob set is not inherited as defaults.** Salience floor, lead days, grace days, cue
  strength, fires per window, horizon lines per wake: each ships with a recorded
  calibration and a fixture-bounded window, or ships disabled (scar §2.8). v1's values are
  recorded in §12 as the starting point.
- **The gate record that must pass before this channel turns on is kept, not dropped.**
  PR-A through PR-F are restated as v2 gates by `tools/replay/`; the discipline — commit
  the bar *before* the mechanism is allowed on — is the harvest, and the numbers are
  calibration.

## 5. Contract

**Inputs** — memories carrying an event date at a stated precision; the lived-day clock;
the cue and gate machinery of `recall/`; per-occasion firing history; the previous
session's affect summary; the observer predicate.
**Outputs** — at most a line or two on the session's horizon, framed *"remembered, not
tasks"* (day-dated items only, since 2026-09-26; a plain item due the day the wake is read
— dated the day asked about or the next, `plainDueOn` — first, ahead of the salience
order and the count, 2026-10-10), and/or a temporal cue fed into the
ordinary turn-time pass; for a PLAIN item, a claimed record the host turns into one line on
its day (§3's named exception) — records, never words; firing-state transitions;
telemetry by reference; and for a repeating date, whether an occurrence is still
undelivered, which the caller turns into one credited use (§3) — this module writes no
physics.

**Guarantees** — **[M]** mechanized, **[A]** advisory:

1. **[M] There is no bypass lane for a quiet item.** A temporal cue enters `recall/`
   through the same activation and gate path as any other cue; a test asserts no second
   injection path exists. The plain lane (§3) is the one named exception, and this module
   still holds no words for it — it hands out records, and a test asserts the exports.
2. **[M] Eligibility is a pure predicate, computed at read time.** Nothing stores
   "prospective"; nothing has to clean it up.
3. **[M] A missing or year-only encode date fails closed.**
4. **[M] A temporal cue alone cannot reach the loud tier.**
5. **[M] All four once-ness brakes are independently enforced**, and referenced-stop is the
   decisive one; its live callers are `drewOn` (`Counterpart#creditDrewOn` →
   `Prospective#actedOn`, 2026-10-11) and a `done` at a repeat
   (`counterpart-deposit.ts#closeOccurrenceFor` → `Prospective#closeOccurrence`, 2026-10-20),
   and a new day at a repeat (`closeOccurrenceFor` → `Prospective#closeMovedOccurrence`, 2026-12-04).
6. **[M] Arrival cues are suppressed during refractory, and the horizon beat is suppressed
   wholesale after a high-affect previous session.**
7. **[M] Rescheduling is a compare-and-swap that names the current value**, so a stale
   proposal cannot clobber a fresher date; the old value is archived with a reason.
8. **[M] The firing key is the window.** A clock repair cannot re-arm a spent window.
9. **[M] Firing state never advances under observer** — an evaluation must not consume the
   real store's fire budget (scar E7).
10. **[M] Out-of-window fires and fires during refractory are hard-zero criteria**, scored
    by an **independent** scorer that implements its own window arithmetic rather than
    calling the code under test — *a shared bug must not grade itself* (§17.2).
11. **[A] The horizon line's exact wording and whether a post-window grace beat is warm or
    creepy are open probe questions, deliberately.** *The words are load-bearing for tact,
    and that is an honest thing for a spec to say.*
12. **[A] Every dated memory's window ends in a state its rows name** — fired, told
    (`prospective.plain`), referenced (stopped by `drewOn`), or passed — derived at read
    time, never swept. What reaches a person is counted where they look: the dashboard
    counts reminders said plainly and quiet footnotes (and lists what is waiting), and
    doctor's plain-due reading counts a plain reminder due on a day a session ran and never
    said (scar §2.17); a done one-off is not owed there either, as `plainDue` tells it
    nothing (UR1, 2026-12-06, `fired.ts#plainDueReading`). A `done` that sends a date at a
    plain one-off is dated quietly, not plain (`carryReminder`); a sent `remind` wins. That
    holds for a date still ahead too (a range ending after today), which the door's
    `doneDateAsOccurred` leaves dated: it arrives quietly, never as a plain line. The
    reading takes the row's status as it is today for every past day in its week, so a
    reminder marked done after its day reads as not owed on that day too (lightly held: the
    store keeps no status history the reading could ask). `exitReport()`, which classified every window and had no caller, was
    removed 2026-10-11 (decided by the group-5 builder, lightly held): nothing read it, its
    `superseded-by-reschedule` exit rested on `reschedule()`, which a revision's
    `carryReminder` replaced, and its `faded` exit cannot happen before a date now that the
    date is held.

## 6. Scars honored

**E7** (no firing-state advance under observer) · **E8** (windows, ramps, and once-per-day
brakes run on lived days) · **§2.1** (firing state is transactional rows, not a
hand-serialized map with three writers) · **§2.4** (a suppressed fire is a distinct record
from a fire that never became eligible) · **§2.8** (every ramp constant ships measured or
disabled) · **§2.16** (the "would this still be true after the date passes?" test is the
admission criterion, with a named negative example) · **§2.17** (exit paths are counted —
since 2026-10-11 by what reached a person, G12).

## 7. Open questions

1. **Is the post-window grace beat — "how did the move go?" — warm or creepy?** v1 shipped
   this as an explicit lived-probe question and never answered it. Carried forward as open,
   deliberately.
2. **Does the horizon belong in the wake briefing at all**, now that the briefing is
   ranked by strength rather than assembled from lanes? A dated memory near its window has
   a real claim on attention; expressing that as a strength modifier instead of a separate
   lane would be simpler and more brain-faithful.
3. **What replaces `session dedup` if `recall/`'s per-session gate state is not persisted?**
   One of the four brakes depends on it — see `recall/` open question 1.
4. **Is "plain" the right amount of loud?** (2026-09-26.) Once on the day, twice for a
   month or range, only on the stated span — no lead-day warning. Since 2026-10-11 a missed
   DAY is told once, late, inside its grace (§3); a month's or range's missed last day is
   not. The owner's first weeks of use answer it; nothing here measured it.
5. **What should repeat beyond a day?** (2026-10-09.) "Every October" (a month, yearly),
   "hourly", every other week, "the first Monday" — each left out, loose first, until a
   real use asks for one.
