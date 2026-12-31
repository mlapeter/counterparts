# `prospective/` — implementation notes

Choices the CONTRACT does not make, recorded here rather than left to be re-discovered
from the code. None of these is a guarantee; each is the smallest brain-faithful rule
that could work (constitution line 15), and each names what would have to fail before
machinery is added.

## 1. Calendar days for windows, lived days for brakes

Scar E8 says windows, ramps and once-per-day brakes run on lived days. That is
implemented as a SPLIT, deliberately:

- **Window bounds and the ramp are calendar arithmetic** on the event date. "Three days
  before September 4th" is not computable in lived days, because nobody has lived the
  days between here and there yet — the lived-day clock only counts backwards over days
  that happened.
- **The once-per-occasion brake is lived days.** `last_fired_day` is the store's
  lived-day integer, and `fire()` compares against a lived day the caller passes (or
  `store.livedDay()`). A week away therefore cannot spend a week of fire budget.

The scar's intent survives intact: the thing that must not be inflated by absence is the
FIRING RATE, and firing rate is on the lived clock.

## 2. Nothing in this module reads a clock

`at` (a `YYYY-MM-DD` calendar key) and `day` (a lived-day integer) are arguments
everywhere, following `recall/`'s injectable-clock pattern. Two payoffs: as-of questions
("was this arriving on July 5th?") are the same code path as today's, which §4.2's
three-dates rule requires; and every test is hermetic without sleeping or freezing time.

## 3. `task-state` is excluded by the type system, not by a refusal code

§12 G3 excludes task-state "structurally". In v2 that is literally true: `Kind` is
`self | person | entity | skill | place | fact` and there is no task member, so a
task-state memory cannot be constructed to be refused. `EXCLUDED_KINDS` therefore lists
only `skill`. Minting a `task-state` refusal code that can never fire would be a number
in a log that is not a monitor (scar §2.4) — the opposite of the point.

## 4. The salience floor reads `sal()`, never `strength()`

§12 G2 names the predicate's inputs: event date, encode date, salience, flags. Salience
is fixed at encoding, so the floor is stable and a memory cannot become prospective by
being used. Reading decayed strength here would ALSO quietly contradict §12 G10 (no decay
exemption before arrival) by turning decay into an eligibility input on the arrival path.
Strength appears in an `Arrival` for ORDERING only, and `recall/`'s ordinary gate is
where a faded memory actually loses — which is the whole "no bypass lane" claim.

`sal()` is imported from `physics/`. A local mean would be a second implementation of the
one arithmetic rule, which is exactly the divergence v1's "two clocks" produced.

**Revised 2026-09-26 (owner decision, PR #243 review).** A memory with an EXPLICIT
`eventDate` (the `event_date` column its author wrote) no longer faces the floor: choosing
a date is itself the importance signal, and an ordinary note sits at the 0.25 authored
default, so the floor made quiet reminders dead for most notes. The floor still gates a
date a caller extracted (`extraDates`). With the floor lifted, decay needed saying
explicitly, so the predicate gained a `faded` refusal — strength at or below
`FADED_STRENGTH`, the same line §8's `faded` exit uses, computed by `load()` so `derive`
stays pure. That is G10 kept, not broken: a dated memory that faded before its window
still does not arrive. Archived, journal and skill still refuse as before. Measured end to
end: a quiet `note` at the authored default reaches the footnote tier on its day and spends
its fire (`test/prospective-review-pr243.test.ts`).

## 5. Ramp shape: linear, two anchors, both CAL

`RAMP_OPEN = 0.4` rising to 1 at the peak, then falling to `RAMP_CLOSE = 0.2` at the last
grace day. Linear, because there is no measurement to justify a curve: v1 recorded lead
DAYS and grace DAYS and never a shape at all, so any curve here would be invented
precision (scar §2.8). The month case falls out of the same two anchors — a month window
peaks on the 1st and decays across the whole month plus grace, which is §12 G4's "a
stated month *means* early month more than the 29th" as arithmetic rather than as a
rounded date.

Replace this with a measured shape when `tools/replay` has one; until then it is two
numbers in the TUNABLE table where they can be audited.

## 6. A fire is a surfacing that HAPPENED, not an offer that was made

`arrivals()` writes nothing; `fire()` is a separate call the caller makes after
`recall/`'s gate actually admitted the memory. This mirrors `recall/`'s build/record
split and it is what makes "arrival is a cue, not a command" structural: nothing in this
module can cause the surfacing whose budget it counts, and a session that computes
arrivals and then decides to stay quiet has spent nothing.

The brakes therefore run TWICE — advisory in `arrivals()` (do not offer a cue for a spent
window) and authoritative in `fire()`. They are one function, `brakeFor`, so the two
paths cannot disagree about what a spent window is.

## 7. The four store states, and why `expired` is both written and derived

| state | meaning | who writes it |
|---|---|---|
| `armed` | a derived window, no fires spent | `arm()`, `reschedule()` |
| `fired` | >= 1 ambient fire spent; budget may remain | `fire()` |
| `suppressed` | TERMINAL by referenced-stop — the decisive brake | `reference()` only |
| `expired` | TERMINAL: the window closed, or a reschedule replaced it | `expire()`, `reschedule()` |

`expired` is also what a row with NO stamp reads as once its window passes, because
`phaseOf()` says so. That is §12 G2 doing its job: the property expires by itself and
nothing has to sweep. `expire()` exists for the explicit case (a reschedule retiring a
window), never as a cleanup pass.

Terminal states are never resurrected. `arm()` on a spent key keeps the spent state — the
firing key is the window (§12 G9), so a clock repair, a replayed hook, or a stale caller
cannot re-arm what is done.

**arm records, fire judges.** `arm()` accepts any well-formed key without re-deriving,
where `fire()` re-derives every time. The asymmetry is deliberate and cheap: an arm is a
note-to-self about a window, and a wrong one is inert — `fire()` refuses it as
`window-not-derived`, `arrivals()` never offers it, and `exitReport()` classifies it as a
window that passed. Nothing downstream trusts a row, so nothing is gained by making the
cheap write expensive.

## 8. The `faded` exit is defined here, not in the contract

§5 G12 names four exits — fired, expired, superseded by a reschedule, faded — without
saying what separates the last two. The rule implemented: a window that closed with zero
fires exits **faded** when the memory is archived, or when its decayed strength is at or
below `FADED_STRENGTH` (defaulting to physics' `PHI_PRUNE`); otherwise **expired**. The
distinction is worth having because it answers different questions: `expired` means the
occasion passed unremarked, `faded` means the memory itself stopped mattering first,
which is §12 G10 working rather than a miss.

`referenced` and `open` are counted alongside the contract's four. A window that ended
because the memory was actually USED is the best exit there is, and folding it into
`fired` would hide it.

## 9. Recurrence stays absent, and so does anything that could grow into it

**Was true until 2026-10-09** — the owner lifted it; §15 is what replaced it.

No re-arm, no next-occurrence, no "annual" flag, no date arithmetic that produces a date
the author never stated. The recorded punt (CONTRACT §4) is not a to-do: annual re-arm is
scheduling physics, and scheduling physics is where task-queue behavior creeps back in.
A birthday that matters will be remembered again, by being lived again.

## 10. Open, deliberately

CONTRACT §7's three open questions are untouched by this implementation:

1. Whether the post-window grace beat ("how did the move go?") is warm or creepy. The
   grace days exist and the ramp tails through them; whether anything is ever *said*
   there is not this module's call, and the wording — which is load-bearing for tact —
   does not exist anywhere in this directory.
2. Whether the horizon belongs in the wake briefing at all, or should be a strength
   modifier. `horizon()` returns records, not lines, so either answer stays reachable.
3. Session dedup's home — INTERFACE-GAPS #3.

## 11. Two durable rows, added 2026-09-20 (E2)

Until today this module wrote no event at all — the 2026-09-17 mechanism inventory found
"zero `appendEvent` in the module" and marked both prospective rows RING-ONLY. `fires` is
a counter and `last_fired_day` is one day, so the store could say a window had ever fired
and never *when*, never how often, and never why one did not. The owner's fourteen windows
carried counters from a v1 import with `last_fired_day` null on every one, and nothing
could tell that from a mechanism working quietly.

**Two names, not one with an `outcome`.** `prospective.fire` for a fire,
`prospective.fire.refused` for a brake that held. A refusal counted as a firing is exactly
the bug the fired view exists to catch, and two names keep them apart in every reader by
construction — the same split `snapshot.taken` / `snapshot.failed` makes for the same
reason.

**The refusal is latched per memory, window, reason and lived day.** Eligibility is
re-derived every turn (§12 G2), so an unlatched row would write once a turn forever for a
window whose date has passed. Latched, it says "this window was stopped by this, on this
day", which is the smallest fact that answers the question.

The ring emits are untouched: they are the live debugging channel and they die with the
process. What is new is the half that outlives it.

**Was true until 2026-09-26:** `fire()` had one caller in the whole tree
(`tools/demo/seed.ts`). §12 names the live one.

## 12. PR B, 2026-09-26: reminders actually working

Owner decisions of 2026-09-25/26, all experimental working defaults.

**The date is a field the model writes.** `note` and every `session_end` entry (so the
write-up door too — it deposits through the same `depositEntries`) take `eventDate` in the
v7 shapes and `remind: "plain" | "quiet"`. The MCP adapter checks the date with
`time.ts#parseCalendarDate` before anything is captured and refuses an unreadable one by
name, listing the shapes; `remember/proposals.ts#intake` checks it again at the one front
door (`EVENT_DATE_UNREADABLE`, `REMIND_UNKNOWN`). `mint.ts` writes it to the column and
`remind` to `meta.remind` (`CUE_MODE_META`) — no schema bump. `remind` with no date is
dropped, counted, and said in the tool's reply; the memory still lands. The sweep never
dates anything.

**The caller of `fire()` is `Counterpart#spendArrivals`, reached from
`Counterpart#recallForTurn`** — the UserPromptSubmit hook's recall. `recallForTurn` now
reads `arrivals()` itself (so each cue keeps its window key), hands the cues to recall as
`turn.temporal` (so `composeTurn` does not read them a second time), and after the gate
spends one fire for each arrival whose memory the turn actually surfaced or footnoted. An
aborted turn spends nothing; an observer's `fire()` stands down on its own. The wake's
horizon lines do NOT spend a fire: the bundle is rendered at a boundary and served to
every session until the next one, so a render is an offer, not a surfacing. They are
bounded anyway, because `horizon()` reads `arrivals()` and a spent window is not offered.

**Enumeration is the index.** `arrivals()` asks `Store.datedMemories(at − GRACE_DAYS,
at + LEAD_DAYS)` — exactly the memories whose window can be open — plus any `extraDates`
ids; `exitReport()` asks `datedMemories` over all time with archived rows included, plus
`Store.prospectiveMemoryIds()` for rows that outlived a cleared date. No `store.list()`
scan remains. Two consequences: `window-not-open` and `window-passed` are now reachable
only through a caller's `extraDates` (the index never hands over a date whose window is
shut), and the old sources are gone — `happenedOn` (a past date by name, and every
belief's `statedOn` lands there) and the `meta.eventDate` convention (nothing ever wrote
it). Nobody had dated memories yet, so nothing was migrated.

**Range precision, and year.** A range `a..b` opens `LEAD_DAYS` before `a`, holds full
intensity from `a` through `b` (a plateau: "late October" means all of it), and decays
through grace after `b`. Its key is `r:a..b`. A year still has no window and is never told
plainly: it names no day it could mean.

**The four July tune questions** (bansai `eval/replay/GATES.md` finding 3), each with an
acceptance test in `test/prospective-reminders.test.ts`:

- (a) *Stagger month warmth.* A month's peak is its 1st plus a stable per-memory offset
  (FNV-1a of the id, mod `MONTH_STAGGER_DAYS` = 7). The window KEY is unchanged — the
  stagger lives only in `peakOn` — so G9 holds.
- (b) *Space a month's fires so it gets an "after" beat.* With `FIRES_PER_WINDOW >= 2`, a
  month or range window's last fire is held (`held-for-after`) until the stated span has
  ended; it can then land in grace. Applied to ranges too, since a range front-loads its
  budget the same way. A day window is untouched: it already had grace.
- (c) *Only day-dated items take wake lines.* `horizon()` filters to day precision. Month
  and range items still arrive as cues every day of their windows. **Since 2026-11-16 a
  range takes one too** (see the last section); a month still doesn't.
- (d) *Imminence breaks salience ties.* `arrivals()` sorts by ramp × strength; scores
  within 1e-9 are a tie, broken by days until the span starts, then span width (narrower
  first), then key. The v1 caveat — month items must not be starved by a stream of
  imminent day items — is bounded as v1 said: each occasion needs at most two slots, and
  (c) already takes months out of the wake entirely.

**Plain items** (CONTRACT §3's named exception). `plainDue({at})` lists plain memories
whose STATED span covers `at` (no lead, no grace) and whose beat has not been told;
`claimPlain` writes the `prospective.plain` row with a `dedupKey` per memory, window and
beat, and returns true only when this call wrote it — so two hook processes cannot both
say it. `Counterpart#plainDueToday` reads and adds `what` (title, else the first line);
`claimPlainReminder` claims one; `plainReminders` is the two together. The claude-code
adapter words it (`hooks.ts#plainLine`, clipped to `PLAIN_WHAT_MAX_CHARS`), puts it under
the `Now:` line for the model, and returns it as `notices` + `plain` for the terminal's
`systemMessage` at SessionStart and at a prompt (a day that began mid-session is said at
the next prompt) — UNCLAIMED: `bin/hook.ts#deliverTurn` claims only once it knows the
envelope carries the line (see the review, below). Beats: `day` on the day; `opens` the first
day a month or range is seen open; `last-day` on its last day. The latch is by beat, and a
beat belongs to a CALENDAR day — not the lived-day counter, which only moves at a boundary
and would keep "today" shut all morning. No salience floor: the floor gates unasked
surfacing, and an ordinary note sits at the 0.25 authored default. A plain item told today
is not also offered as a quiet cue that day (`told-plainly-today`). A confidential one is
told only in the owner's own session, recall's boundary gate kept by hand.

Two edges, named by the builder. The model's copy sits under the `Now:` line, above the
wake block; the delivery check finds the wake's sentinels by searching the attachment's
text, not by line, so the extra lines cost it nothing. The second — a beat claimed before
anyone knew the envelope would carry it — was FIXED by the review (below).

**The review's fixes (2026-09-26, `docs/adversarial-review-pr243-2026-09-26.md`).**

- *Claim only what is certainly leaving.* The adapter returns plain lines UNCLAIMED;
  `bin/hook.ts#deliverTurn` puts them first among the notices, probes the envelope, and
  claims (`ClaudeCodeAdapter#claimPlain`) only if it fits. No room — a ~9 KB wake at
  SessionStart leaves none in the host's 10,000-character envelope — means no claim, and
  the lines are stripped from the model's copy too (`withoutPlain`), so the first prompt
  says them instead. A claim lost to another process strips the same way. The update
  notice can no longer cost a plain line that fit: when the two do not fit together, the
  delivery without the update notice stands.
- *The page writer's headless child* (`COUNTERPARTS_PAGE_WRITER`; removed with host mode
  2026-09-29 — the nightly run's child, `COUNTERPARTS_NIGHT_RUN`, is told nothing the same way) is told nothing, so it
  cannot spend a beat nobody sees (`HookInput.pageWriter`). Any OTHER headless `claude -p`
  with the hooks on still can: SessionStart gives no sign it is headless.
- *Said outright means not also cued* on the same prompt: the plain ids are withheld from
  that turn's temporal cues (`recallForTurn`'s `withhold`), since the claim that makes
  `told-plainly-today` true now lands after recall.
- *A fire row carries its calendar `date`*, as the plain row does, so the fired view counts
  it on the day it was asked in any zone (the gauge test failed in Pacific/Auckland).

The dashboard's "N today" counts rows on the current LIVED day, like its seven-day window;
it stays on yesterday's number in the morning until a boundary moves the clock.

**Still not wired:** `reference()` (brake 4, referenced-stop) has no live caller — when the
model uses a dated memory, nothing yet stops its window. *(Wired 2026-10-11 through
`drewOn`, §20.)* Session dedup (brake 3) is still
in-process only, and every hook is its own process, so in live use brakes 1 and 2 are the
ones doing the work. No bad-day or crisis switch was flipped: `refractory` and
`previousSessionHighAffect` exist, and no live caller passes them.

## 13. A revision owns the reminder (review N7, 2026-09-26)

The review's N7 said a `note` with `updates:` and no `eventDate` minted an undated
successor, "once the old one is superseded the reminder is gone". The premise was half
right: revising an ORDINARY memory is link-only (`revision.ts`'s table) — nothing
supersedes it — so the old row kept its date and kept coming back, while the newest version
of the thing was undated. Carrying the date over alone would therefore have doubled the
reminder (two live dated rows; the plain latch is per memory, so said twice on its day),
and a reschedule already left the old day firing.

So the carry and a move, in `Counterpart#carryReminder` / `#moveReminder`, on the authored
path only: field by field, what the author sent wins, `eventDate: null` drops the date,
anything left out comes from the memory being revised; then the revised row's date is
cleared with `Store#revise({ eventDate: null, reason: "reminder-moved" })`, which keeps the
old date in its version (constitution 7). One reminder, on the newest memory. `remind`
carries on its own, so a reschedule of a plain item that does not repeat `remind` stays
plain, and `remind` alone on a revision reshapes the carried date rather than being
ignored.

Only for an address the author DECLARED and the store resolved. A content-matched link is
the engine's guess; moving a date off a guessed row would be a wrong write, and leaving it
where it is loses nothing. The sweep never dates anything and builds its proposals without
a `DateIntent`, so it neither carries nor moves.

**The adversarial review of #247 (same day) closed three holes in the first cut.**
(`docs/adversarial-review-pr247-2026-09-26.md`.)

- *The reminder is found where it moved.* The old row stays LIVE after a move (link-only),
  so recall keeps showing it and the model's next `updates:` names it again — the normal
  case, not an edge. The first cut read the date off that row only, found none, and so a
  cancel by the old id did nothing (silently) and a reschedule by it minted a second dated
  row beside the carried one, at quiet. Now the move writes `meta.reminderMovedTo` on the
  old row in the SAME `revise` that clears its date, and `Counterpart#reminderHolder` walks
  that chain (each hop through `Store#resolve`, bounded by `DATE_LINEAGE_MAX`) to the
  live memory holding the date; `from` in the reply names that holder. A cancel that finds
  no dated memory at all now says so (`reminder: { cleared: false }`).
- *A move is not a new reminder.* The plain latch and the quiet firing rows are keyed by
  memory id, so the successor started with nothing spent: a month or range already opened
  was told "opens" again on any later day of it (not only the same day, as first noted), and
  a quiet window the assistant had already used came back with a fresh budget. The
  successor's `meta.reminderFrom` names its predecessor, and `lineage` lets the plain reads
  (`plainTold`, `plainToldOn`) and the brakes (`firingRowsFor`, in `arrivals` and `fire`)
  count what was spent for the SAME window key on the memories it moved through. A new date
  is a new key and starts fresh, as `reschedule` does. Read-side on purpose: copying the
  plain rows would have added `prospective.plain` rows for tells that never happened.
- *An archived holder carries nothing*, matching `revision.ts`'s `target-archived`: a
  reminder that faded or was put away is not revived onto a live row by a revision.

Still open, left alone: the old memory's firing rows stay where they are, so `exitReport`
can count a moved window twice (once per memory; moot since 2026-10-11, §20: `exitReport` is removed); and a failed clear (`moved: false`,
evented, `unmoved: true` in the reply) leaves the reminder on both rows — a double, never a
loss, because the successor is minted first.

## 14. A told plain reminder leaves "Arriving" (2026-09-29)

A dated memory stays in the wake's horizon lane from `LEAD_DAYS` before its date to
`GRACE_DAYS` after. A PLAIN reminder that was said outright on its day then sat in
"Arriving:" for a week more, as though still to come. `horizon()` now leaves out a plain
arrival whose window's LAST beat is told (`toldForGood`: `day` for a day item, `last-day`
for a month or range). Only the lane: `arrivals()` is unchanged, so recall's cue path still
finds it; quiet reminders are unchanged; a plain reminder whose day passed UNTOLD (no
session that day) keeps its grace week in the lane.

Named, not proved through the lane: month and range items take no wake line at all
(tune question c), so the `last-day` half of the rule has no visible effect today. It is
written for both precisions so the two cannot drift if that changes.

## 15. A date that repeats (2026-10-09, the owner's design, held lightly)

`recurring: daily | weekly | monthly | yearly` on a `note` or `session_end` entry, beside
`eventDate` and `remind`, anchored on the event date. What the build chose:

- **Where it lives: `meta.recurring`, beside `meta.remind`** (`store`'s `RECURRING_META`).
  No schema bump: the owner wanted it in 0.3.13 without a store-format change, and a
  build that never heard of it (0.3.12) reads the same file and sees a one-off date that
  has passed — inert, never wrong in the loud direction. The anchor stays on
  `event_date`, as stated, so `datedMemories` keeps its meaning ("the date as stated
  reaches this span"); `Store.recurringMemories()` is the other half — live rows with a
  day `event_date` and the word in meta, a loose text match on the meta (as
  `planCandidates` does for `unresolved`) that the parsed meta confirms. `arrivals()` and
  `plainDue()` union the two; `time.ts#occurrenceBetween` decides which repeats reach the
  span.
- **Prospectivity is still derived.** `contentDates` carries the rule to `derive`, which
  asks `windows.ts#recurringWindowAt` for the ONE occurrence window open on `at` — or the
  next, pending. Nothing is re-armed and nothing is stored per occurrence until it fires,
  exactly as a one-off date. A repeating date therefore never reads `window-passed`.
- **The key is the occurrence's date** (`d:2027-05-14`). That one choice makes every
  per-window brake per occurrence without a line of its own: `FIRES_PER_WINDOW`, once per
  lived day, the plain latch per beat, referenced-stop, `told-plainly-today`. And it is
  what keeps a revision from telling or firing the same occurrence twice: `lineage`
  (§13) counts what was spent "for the SAME window key" on the memories a reminder moved
  through, and an occurrence's key does not change when the words do. A revision that
  moves the anchor to another day of the year starts fresh, like a reschedule.
- **Two occurrences are never open together.** Lead (3) and grace (7) make a window
  eleven days wide, so a weekly date would have two open and a daily one eleven, each with
  its own fire budget — a task queue by arithmetic. So each occurrence's window opens no
  earlier than the day after the previous occurrence and closes the day before the next
  one opens: the coming lead wins over the last grace. Daily: the day. Weekly: Friday to
  Thursday around a Monday. Monthly and yearly: untouched.
- **Only a day repeats.** A month, a range or a year beside `recurring` is refused at the
  door (`recurring-needs-day`, `RECURRING_NEEDS_DAY`); a revision that moves a repeating
  date to a month drops the repeat and says so. "Every October" is an owner question
  (CONTRACT §7.5), not a gap.
- **The calendar is `time.ts`'s**, counted from the anchor every time: monthly on the
  29th–31st falls on the last day of a shorter month; yearly on Feb 29 falls on Feb 28 in
  a common year; never an occurrence before the anchor. `readableRecurrence` gives the
  words ("every May 14", "every Monday", "every month on the 31st", "every day"), from the
  anchor so a February occurrence of the 31st still reads as the 31st. Words live there,
  not here: this module still exports nothing that produces text.
- **Carried field by field on `updates`** (`Counterpart#carryReminder`; two per-occurrence
  exceptions since: a `done` with no date, §21, and a new day with no `recurring`, "Moved this
  once" below): sent wins,
  `null` stops the repeat (the date stays, once), left out comes from the memory being
  revised. The old row keeps its `meta.recurring` when its date is cleared — inert with no
  date, and kept in its version either way.

Named, not fixed *(both moot since 2026-10-11, §20: `exitReport` is removed, and the
dashboard's waiting list shows a repeat's next occurrence)*: `exitReport` (§5 G12, "every dated memory names its exit") sees a
repeating memory's CURRENT or next occurrence, plus any past occurrence that left a firing
row. A past occurrence nobody fired — a quiet birthday in a week with no sessions, or a
plain one told only through the plain latch, which writes an event and no firing row —
exits nowhere, so G12 is narrower for repeats than for one-off dates. And a past
occurrence's row is re-derived with `windowFor`, which does not know the clipping, so its
phase can read a few days long. Both only colour the exit count. The dream's
"coming up" list and the dashboard's "ahead" list read `datedMemories` alone, so they do
not show a repeating date's next occurrence yet.

Review of #339 (2026-10-09), measured through the hooks with an evening boundary each
simulated day:

- **A daily repeat takes no wake line** (`horizon()`). The wake is rendered at the
  boundary with `at` = that evening's day (`runner.ts`) and read the next morning, so a
  quiet daily read "due <yesterday>, every day" at every first wake, and kept one of the
  two lines for good. A one-off's date is fixed, so a day-old render of it stays true. A
  plain daily is still said outright each day; a quiet one still cues recall each turn
  (one fire a day). A weekly one keeps its line; rendered on the Thursday it closes, it
  reads last Monday at Friday's wake — one day in seven, like a one-off's grace.
- **A quiet weekly spends both fires in its lead** when it is surfaced every day: Friday
  and Saturday, and nothing on the Monday itself. That is the one-off rule (a day window
  holds no fire back for its day); a repeat just shows it every week.
- **Decay still holds, and a repeat has to outlive it** (named here; the owner's answer
  is the next section). A memory noted at the default salience fades below `FADED_STRENGTH` and becomes
  prunable at about 152 lived days unless it is used: `derive` then refuses it as
  `faded`, and once prune archives it `recurringMemories()` no longer finds it, so even a
  plain repeat stops. A one-off dated that far out has the same fate; a birthday or a
  daily pill is meant to last for good.

## 16. A repeat is kept alive by coming round (2026-10-09, the owner's decision, held lightly)

The answer to §15's last bullet. **Each occurrence that is actually delivered counts as a
use of the memory**, the way rehearsal keeps a memory alive, and the prune refuses a live
repeat by name. What the build chose:

- **Delivered, not computed.** The two points where an occurrence certainly reached
  someone: a quiet fire (`fire()`, which `Counterpart#spendArrivals` calls only for an
  arrival the gate put in the turn's surfaced or footnoted set) and a plain line the
  host claimed (`claimPlain()`, which the hooks call only for a line their envelope
  carries). The wake's horizon lane is not one: it is rendered at the boundary and read
  later, and a weekly or longer repeat in it also cues recall, which fires.
- **Credited by the composition root, not here.** `Counterpart#creditOccurrence` calls
  `store.reinforce(id, day, "surfaced")` — the seam recall's credit ends in, so physics'
  own refusals (birth day, already credited today) hold. This module only answers the
  read `occurrenceUndelivered(memoryId, windowKey)`, asked BEFORE the fire or the claim:
  the memory still repeats (`recurrenceOf`, read now) and nothing has delivered this key
  yet — no fire row with a fire spent, no plain beat told, on the memory or one its
  reminder moved from (`firingRowsFor`, `plainTold`). Firing state stays firing state; no
  new durable row and no new event name, because the two latches already there are the
  record of a delivery.
- **Once per occurrence.** A quiet weekly fired on two lived days is credited on the
  first; a plain weekly fired quietly in its lead and told on its Monday is one
  occurrence, credited at the lead fire. A daily one is credited each day it is said.
- **`surfaced`, not `referenced`.** It was shown; nothing says the reply used it. And a
  surfaced credit earns no return (`creditReturn` refuses `not-referenced`), so a daily
  reminder about myself cannot reach the core's slow lane on the calendar alone.
- **Not a one-off, and not a dropped repeat.** `recurrenceOf` is read at the moment of
  credit, so a one-off date (its key `d:2027-05-14` looks the same) is never credited,
  and a repeat revised with `recurring: null` stops being credited from that revision on.
- **The prune's sixth gate** (physics NOTES, 2026-10-09). One credit a year does not
  carry a yearly repeat across 365 lived days at the default salience; measured through
  the hooks, the test's birthday was let go 263 lived days after its first May 14
  without the gate. `pruneVerdict` refuses `recurring`, as it refuses `protected` — but
  only where the floor would otherwise have let it go (review of #341): a repeat above
  the floor is held by `above-floor` alone. Named on every live repeat every night, it
  read in the fired view as a refusal and turned the prune row BLOCKED on any store with
  a pill reminder and nothing pruned that week.

**A live repeat is not refused `faded`** (review of #341, 2026-10-09). The build first
kept the `faded` refusal and named the gap: between its dates a default-salience yearly
falls under `FADED_STRENGTH`, so `derive` refused a QUIET one at its next occurrence —
alive, unpruned, and silent that year, which is not "so they stay alive". So `derive`
skips `faded` for a memory whose date still repeats (`DerivableMemory.recurring`, set by
`load` from `recurrenceOf`, read now), the one carve-out from G10; the occurrence is
delivered by its own remind rules and credited as above. Fading itself is unchanged: the
strength recall and the views read still decays between dates, and an arrival's
`strength` still orders it among the day's arrivals. A one-off date, or a repeat whose
`recurring` was dropped, is refused `faded` as before. Measured through the hooks: a
quiet yearly `fact` at the default salience, under `PHI_PRUNE` before its 2nd and 3rd
dates, fires on both and is credited each time (`test/recurring-reinforce.test.ts`).

Named, not fixed — **the same-day stronger credit.** If the reply also quotes a repeat
that recall surfaced loud on the turn its occurrence fired, the boundary's `referenced`
credit for it is refused `already-credited-today` (physics' one credit a lived day): that
day counts at 0.25 instead of 1, with no return. Only a repeat, only on the day its
occurrence is first delivered, and only when it was loud; a temporal cue alone is
footnoted and earns no boundary credit anyway.

## 17. The grace days, said in the past tense; a told reminder leaves the wake at once (2026-10-09)

The owner read an Arriving line due 10-08 on 10-09. By design: a one-off stays in the
horizon lane through `GRACE_DAYS`, and the wake composed at the 10-08 evening boundary is
read the next morning. What was wrong was the tense — `(due 2026-10-08)` under
"Arriving:" reads as still to come. `self/` now says `(was due …)` for a date behind the
day the wake was composed for, and the delivery says `(was due yesterday, …)` the morning
after (self NOTES, 2026-10-09). Nothing about which arrivals the lane selects changed:
whether the grace beat is warm or creepy is still open question 1.

One real bug beside it: a PLAIN reminder told on its day (2026-09-29, §14) left the lane
only at the next render, and a day's first render can come before the day's first
telling. `Counterpart#claimPlainReminder` now marks the wake behind (`told`) on a day's or
a last day's beat, so the next turn-end worker re-renders without it.

## 18. A plain reminder due the morning the wake is read leads the horizon (2026-10-10)

The owner's wake on lived day 19 left his tax reminder out ("Arriving: 1 — no room to list
them in this wake") while it printed four handoffs (self NOTES, 2026-10-10: the wake now
ranks its lanes in one list, `self/briefing.ts#ROOM_ORDER`). Two changes here, both about
order, none about which arrivals are offered:

- `horizon()` puts first every arrival that is PLAIN and dated the day asked about or the
  next (`plainDueOn`), ahead of the salience-weighted order and so ahead of the
  `HORIZON_ITEMS` cut. Plain-on-its-day is not a question of warmth — `plainDue`'s own
  reasoning. "Or the next" because the wake is composed at the evening boundary and read
  the next morning, and once told on its day the item leaves the lane (`toldForGood`).
- The wake marks those items `due` (`core/briefing.ts#selfRenderer` → `HorizonItem
  .plainDue`), and ranks them above the self page's borrowing.

`HORIZON_ITEMS` stays 2 (v1's calibration). What it leaves out is no longer silent (review
of #367): `horizon()` returns it as `more`, in the same order, and the wake names those ids
in the lane's "N more arriving; recall ids: …" line.

2026-10-11 (decided by random-06, lightly held): past the due-day plain items, the order is
every other PLAIN arrival, then the quiet ones, each by nearest date — whole days either side
of the day asked about, so a date in its grace days is as near as one as far ahead; the
salience order only breaks a tie (`byArrivingOrder`). Found by the 0.3.17 release check on a
copy of the owner's store: two quiet items due the 14th took both lines from his plain tax
deadline due the 15th on the 13th (and would have on the 14th but for `plainDueOn`). The cap
stays 2; if a plain item is still left out, the cap needs to grow, not the order.

## 19. The dated hold, and `faded` no longer refuses a pending date (2026-10-10, Group 1)

Review 03 C4c / 07 C1: under the new curve (power-law, a default note out of reach in ~2 lived
days) G10's "no decay exemption before arrival" would have refused every quiet reminder set
more than a few days out. Physics now HOLDS a dated memory at t = 0 while its window is ahead
(`DatedHold`, computed at the store's read seam), through the date plus `GRACE_DAYS`, which now
defaults to physics' `HOLD_GRACE_DAYS` (one owner), as `LEAD_DAYS` defaults to `HOLD_LEAD_DAYS`; a
repeating date is held through each occurrence's window (lead to grace) and fades between them, as
the 2026-10-09 design says — so every occurrence finds it in reach. After the
window closes the memory is on its own curve from its own anchor, as if it had never been held
(2026-10-11; the steeper "spent" slope is cut). `load()` sets `faded` only when the hold is not
pending, so a pending reminder whose height alone sits at the floor is still asked for.
G10 is reversed, lightly held (decided by b2+f8; on the rules audit; it may also revise the
owner's 2026-09-26 note "decay still holds" — first on Mike's list).

## 20. Group 5: a late beat, the referenced-stop wired, `exitReport` gone (2026-10-11)

Review 07 C3–C5, item 18 of the mechanisms work; the group-5 builder, lightly held.

- **A missed plain day is told once, late** (C4). `plainDue` also reads the days
  `at − GRACE_DAYS .. at − 1` (and, for a repeat, the occurrence `recurringWindowAt` still
  has open): a plain DAY item whose `day` latch was never written is due again, marked
  `late`, until its grace closes. It writes the SAME latch as the day (`…:day`, payload
  `late: true`), so every reader of "was the day told" — `toldForGood` (the lane),
  `occurrenceUndelivered` (a repeat's credit), `plainToldOn`, doctor's `plainDueReading`,
  the hooks' beat key — reads it as told without a line of its own, and two late tellings
  are impossible. A memory written after its date (`learnedOn > eventDate`) was never
  missed and gets none; one with no written date fails closed. A month or a range gets no
  late beat. The host says `This was for Mon 12 Oct 2026: …` (`lifecycle.ts#plainLine`).
  On a copy of the owner's store, a week away (10-12 to 10-19) then a session on 10-20 told
  one reminder due that day and four owed late in one go; nothing caps that (guards loose
  first). The late ones come after the on-time ones.
- **`reference()` has its caller** (C3). `drewOn` credits half a use and stops nothing, so a
  quiet reminder the session had acted on still came back until its two fires were spent.
  Now `Counterpart#creditDrewOn` calls `Prospective#actedOn` for an id that passes its
  guards (shown, live, not replaced), credit landed or not, which references every window
  OPEN on the host's calendar day (`server.ts` passes its own `today()`; no `at`, no stop).
  A plain item is left alone until its last beat is told: the plain line never reads
  window state, but the lane does, and "plain first under Arriving on its day" (§18) should
  not be undone by a session that drew on it the day before.
- **`exitReport()` is removed** (C5). No caller; nobody read its counts; its
  `superseded-by-reschedule` exit needs `reschedule()` (no caller since `carryReminder`), and
  `faded` cannot happen before a date that is held (§19). G12 is now advisory and names the
  counts that are shown (dashboard, doctor). `reschedule()`, `arm()` and `expire()` are still
  uncalled outside tests and the demo; left in place.
- **The dashboard's waiting list shows a repeat at its next occurrence** (C5), with
  `time#readableRecurrence`'s words ("every May 14").
- **A close closes the whole chain; nearby dated memories are listed** (2026-10-14, Group 1
  check-in, lightly held). One obligation (taxes) was found on a plain reminder, a moved
  chain A→B→C→D and a separate list memory; a done note that `updates` one id cleared only
  the holder, and the rest kept their dates. Now a write that closes a dated memory
  (`eventDate: null`, or `status: done` spending it) also clears every other dated memory of
  its `reminderFrom`/`reminderMovedTo` chain, both ways (`counterpart-deposit.ts
  #reminderChain`, read before the move rewrites the holder's pointer, then
  `#closeReminderChain`; reason `reminder-spent`, reported as `reminder.alsoClosed`). The
  write's reply (both `remember` and each `session_end` entry) LISTS other dated memories
  among the nearest of the new memory and the one it closed (`stillDated`, ids, titles and
  dates, at most 5; `McpServer#stillDatedNear`), also when the write meant to close and
  reached nothing; never closes them. Watch whether the model closes what it is shown.
  Review of #493: the walk follows the RAW pointer ids (never `Store#resolve`, which can
  jump onto another obligation through a supersede or merge) and stops at a superseded or
  archived row; it keeps `closeThread`'s guards (a protected memory, and for a non-owner
  session a confidential one or another directory's, keeps its date and is listed with
  `skipped: true`); a cleared one is marked `reminderSpentBy` the closing memory. Undoing
  the write's settle puts back only the holder's date, not the chain's: the settle records
  one reminder, and carrying the chain in it is left for later.

## 21. Done for this time: one occurrence of a repeat closes, the repeat stays (2026-10-20)

Mike's go 2026-10-20, an experiment, lightly held. Found by the ~/random session from the
code: Mike's weekly reminder (every Tuesday, back up the store) came back at 09:15 after he
ran the backup at 08:40 and the session wrote a "backup ran" memory. The only thing that
closed one occurrence was naming the reminder's id in `drewOn` (§20's referenced-stop), and a
plain one not even then, before its line was told. The documented close — `updates` with
`eventDate: null`, or a `done` that spent the date (§20's chain close) — ended the whole
repeat. Any weekly reminder hits this.

- **`updates` at a repeating reminder with `status: done`, no `eventDate` and no
  `recurring: null` closes the occurrence open today** (`counterpart-deposit.ts
  #carryReminder` → `#closeOccurrenceFor` → `Prospective#closeOccurrence`). Nothing is
  carried or moved; the new memory is undated. The window is referenced with `why: done`,
  so the cue path and the wake's lane drop it as they drop a `drewOn` stop, and `plainDue`
  skips a referenced window — the one change here to the plain lane, and it changes nothing
  else, since `actedOn` references a plain window only after its last beat is told. The
  next occurrence is its own key, untouched. Which occurrence (`Prospective#doneOccurrence`,
  review of #540): the one window open that day (`recurringWindowAt`) — unless the day is in
  the NEXT occurrence's lead days and the one before it is unclosed, inside its own grace,
  and was owed (the reminder written by its day). Then the late one is meant: the weekly
  backup done on Saturday when Tuesday's was never closed closes Tuesday's, and next
  Tuesday's comes back as ever; with Tuesday's already closed, Saturday's done closes next
  Tuesday's. With the shipped tunables only a weekly date meets this (a daily one has no
  lead; a monthly or yearly one's grace ends long before the next lead). The answer names
  the date it closed. No window open (a monthly date mid-month): nothing closed, said so,
  the reminder unchanged. "That day" is the door's own clock (`DepositContext.at`), or a
  write-up's `happenedOn`: a daily one written up the next morning closes the day it was
  about, not the morning it was written.
- **The reminder keeps its standing.** The declared revision does not run for this write:
  the link `mint` wrote is the whole effect. A `changed` settle would fade the reminder ×0.5
  under a memory that says one week was done, and a core reminder would take pressure or
  leave the core (`revision.ts#fulfil`). When the occurrence had reached nobody yet, the
  close counts as its delivery — one `surfaced` use (`creditOccurrence`, `via: done`) — so a
  week marked done before it was said keeps the reminder as alive as a week that was said
  (§16).
- **The update guard lets it through** (`closesOrRedates`): a `done` at a memory holding a
  repeating date is a close, and "backup ran" needs few words in common with "back up every
  Tuesday". A one-off date keeps the relatedness read (review of #540): there a `done` drops
  the date and settles the memory, so a careless one must not spend an unrelated appointment.
- **Unchanged:** a one-off dated memory with `status: done` is spent as before (date
  dropped, chain closed, settled `changed` under the done memory) — for a one-off, this
  time IS the whole obligation. `eventDate: null` ends a repeat; so does `status: done`
  with `recurring: null` (the author said stop).
- **The answer says it plainly** (`server-args.ts#occurrenceEcho`): `occurrenceClosed`,
  the date closed, `next`, and a note ("Closed this occurrence only (Tue 20 Oct 2026) … It
  comes back Tue 27 Oct 2026. To end the repeat instead: updates its id with eventDate:
  null."). `stillDated` is not listed beside it: no obligation ended.
- **A write that looks like it answers a reminder due now is told how to close it**
  (`McpServer#answersReminder`, `answers` + `answersHint`, on `remember` and each
  `session_end` entry): a write with no `updates`, `status: done` or `saidBy: owner`, whose
  listed neighbours include a dated memory with an occurrence open, due (on or past its
  first day — not in its lead days) and not closed; in the next one's lead days, the one
  before it when it is still unclosed — the occurrence a `done` would close
  (`doneOccurrence`, review of #540). Offered, never closed.
- **F6b, beside it in `creditDrewOn`:** a named memory superseded or faded under a newer
  one is credited, not refused, when the memory now standing for it (`headOf`) was written by
  this session or born this lived day (`replacedHere` in the result). The old one, not the
  head: the head was born today and physics never credits a birth day. The settle stands.
  Archived (a `corrected` settle archives) is still refused, and `rateShown`'s credit keeps
  the old refusal; both left as they were.
- Check ~10-27 (CHECK-AFTER): the backup reminder closes for the week when Mike says it is
  done, and returns on 10-27.

## 2026-10-30 — a closed folder's plain reminder

- The line above the wake and the person's line named a plain reminder from a folder set off, observer or paused, on both
  wake shapes. `Lifecycle#plainFor` now asks `Counterpart#plainHeldBack` (`dream/slices.ts#reminderHeldBack`): the fence's rule
  (`memoryClosedTo`, what Coming up uses), for work (`isWorkMemory`). `plainFor` is the one seam for a session start, a prompt and
  the MCP `wake`.
- **Held back means not offered.** It never reaches `claimPlain`, so no latch, no credit, no `markWakeBehind`. The next read with
  its folder on finds it. Past its day it is the late beat, inside `GRACE_DAYS` (7); past that it is gone, as any reminder nobody
  could be told. A repeat's next occurrence is its own.
- **It stays out of the quiet road too.** A plain item is withheld from `arrivals` the turn it is said, and is `told-plainly-today`
  after. One held back is neither, so it would come up as a "Quietly available" cue at every prompt, spending fires. The test
  fails that way with the withhold taken out; `PlainLines.held` is there for this.
- **Marked personal, or no folder: told, unlike Coming up.** Coming up's fence holds whatever the mark (#697), so with the shape on
  a birthday written in a folder later set off is said above the wake and not listed under Coming up. Asked for on a real date and
  said once, so the line errs toward telling; the words of a row marked about the owner aren't that folder's work. An unmarked
  fact in a directory is work by the wake's rule and is held. To match Coming up exactly: drop the `isWorkMemory` line in
  `reminderHeldBack`.
- **The setting's read as a write-up reads it** (`writeUpFolders`): none named, every folder is on, as a plain reminder always
  was; one that won't read closes them, so a folder's work waits and the personal and folderless are told. Not `chapterExports`,
  whose `undefined` means both.
- **Doctor doesn't call it a miss** (`FiredOptions.folderOn`), and says the count in its Fired line while the day is in its week
  (`FiredReport.heldBack`): a row's note reaches no doctor line, and past that week nothing else says it. By count, not title: the
  folder is closed. `counterparts fired`, `mechanisms` and the dashboard name no configuration, so they read it as before: due and not said.
- **Left as it was:** with the switch off, the old road's lane in the wake's body and `recall "still open"` still name it; the brief
  held that body byte-identical. Ambient recall still reaches a closed folder's words, and a quiet dated item in a closed folder
  still arrives as a cue: that's the turn's fence, not this line's.

## 2026-11-04 — RF1: a plain reminder shown earlier today folds in later wakes

- **Asked:** several sessions in a morning each showed the same "Coming up → Due today" lines whole (Mike, 11-04). First wake
  of the day whole; later wakes one line, "N due today, shown earlier", its own clause in Coming up's door
  (`(2 due today, shown earlier; 1 more due today; recall "coming up")`).
- **What "shown" reads:** the told latch, `prospective.plain` rows (one per memory, window and beat, `payload.date` the calendar
  day it was told, `payload.session` the session told), via `plainToldOn`, now public, with a filter on the session. Not
  `wake_display`: that table is per memory id, the hints lane only, in lived days, written by the turn-end publish
  (`Store#recordHintDisplay`); it never sees Coming up. No new field, no format change.
- **Whose telling counts (review of RF1):** a latch dated today whose session the host's registry (`WakeHere.sessions`) says
  started today (local date, the store's zone) and isn't headless. A prompt in last night's session after midnight (the 00:12
  hand-back nobody read, `toldForGood`'s note) doesn't count, and since that beat is spent no wake of the day writes another,
  so the reminder stays whole all day: what it did before RF1. A latch with no session, or one the registry has pruned, doesn't
  count. A compaction's wake (`WakeHere.source === "compact"`) folds nothing: that session's model just lost what it was
  shown. `/clear` folds.
- **Timing:** the latch is written by the delivery after the wake is composed (`deliverTurn` → `claimPlain`; the MCP `wake`
  tool composes, then claims), so the wake that first reaches a reminder shows it whole, and one written after that wake is
  whole in the next. The hosted/claude.ai `wake` tool records its session (`noteSession("start")`) before it composes, in the
  store's own directory the registry read uses, so its wakes fold too (pinned in `test/wake-shape.test.ts`). An Agent-tool
  subagent: the only SessionStart on record from one is a `compact` (10-10, `cli`), which claims nothing (`watchedAtStart`)
  and now folds nothing; a subagent `startup` has never been seen.
- **Left as it was:** a dated item that isn't plain has no per-day record of being shown (`fit.index.wake` is one row,
  overwritten at each start, and is lookup evidence), so it shows whole as before; a "wake showed it" record joins the next
  batched store-format change (WORKLIST). The shape-off road is unchanged.

## 2026-11-16 — a range takes a line in "Coming up"

- **What broke:** a memory dated `2026-10-16..2026-10-18` never showed in the wake's "Coming up", before, during or after
  its span, on either road. The day version of it was counted two days ahead, due on its day and overdue after. Cause:
  (c) above. `horizon()` passed only day precision, so a range never reached `core/briefing.ts#horizonFor`, and every
  reader downstream assumed a day (`isDay`).
- **Now (Mike's go):** a range counts like a day item whose day runs from its first day to its last. It is counted on the
  same look-ahead (`LEAD_DAYS` before its first day), due today on each day inside it, and overdue once its last day is
  behind. `horizonFor` sets `today`/`past` from `time.ts#daySpan`, which is the same day twice for a day item, so a day
  item's flags are unchanged. `byArrivingOrder` measures a range by its nearer end, and inside the span it is 0 days away.
  A quiet range leaves the lane's brakes once its last day is behind (`pastQuiet`), the way a day item does. A plain range
  stays through its last day (`toldForGood`).
- **What the lines say:** composition: `(due Oct 16–18)`, then `(was due yesterday, Oct 16–18)` and `(was due Oct 16–18,
  3 days ago)` (`time.ts#shortRange`, `arrivingTense` reading the span by its last day). Shaped: `- 10-16–10-18 · …` ahead,
  `- Due today (10-16–10-18) · …` inside, and `- N days overdue · …` counted from the last day. The shaped
  overdue line would have thrown on a range once ranges arrived (`daysBetween` on the raw text), dropping the whole wake
  to the composition; it reads the span's last day now, a one-day range included. A range is "near" at session start
  (`briefing-room.ts#nearDue`) from its lead through its last day, as a day item is through its day. Pinned in
  `test/range-coming-up.test.ts`, with a day item as the control on both roads.
- **Review of #833:** overdue items sort by the day each became overdue, a range by its last day (the shaped wake, the
  `coming up` door, the composition's oldest-overdue list, the `still open` door's sort key). `happenedAlready`
  (`counterpart-wake-news.ts`) used to cut a range to its first day, so a done row on day one settled the rest of it; now a
  range can have happened only once its last day is the wake's or before, and a done row from its first day (less the
  early days) still counts then.
- **Left as it was:** a month (`2026-10`) still takes no wake line on either road, nor in the `coming up` door (its own
  call; a month "due today" for thirty days is a different question from this gap). `plainDueOn` is still day-only, so a
  plain range is listed as an ordinary due-today line and doesn't lead the lane as a plain day reminder does.

## 2026-11-17 — a dated memory is said by the sentence that names its date

- **What broke (the living journal, month 14):** the shaped wake's "Coming up" and the `coming up` door said a dated
  memory by its first sentence. Tomás's memory opened "On 1 Oct Tomás listed Elena's grey 2014 CR-V…" and only its last
  sentence said "His daughter Marisol is coming home from Denver Friday 16 to Sunday 18 October", the day it was dated
  (2026-10-16), so the visit read as the CR-V listing. (The journal's other report, that a range never took a line, was
  #833 on 11-16; its vendored core already has it.)
- **The signal is a lead dated otherwise** (lightly held): the lead (the title, else the first sentence; a line break
  ends it) gives way only when it names some calendar day and none of the memory's own. A lead with no date is the
  memory's subject and stands ("Tomás has a stress test with Dr. Okafor. It is on Friday 16 October."), as does a real
  title ("Marisol's visit", "Rent") and a lead that names the day itself. A repeat never swaps: its date moves each time
  (`datedSentence`'s `recurring` option, so a host can't swap where the wake wouldn't). Two earlier rules were dropped
  in review: swapping whenever a later sentence named the date lost subjects and good titles; a "title is a clip of the
  first sentence" test isn't needed once the lead's own date is the signal (a clipped lead keeps its "On 1 Oct").
- **Where:** `time.ts#datedSentence(text, eventDate, title, { recurring })` returns the line or null;
  `datedTitleOfRow` is `datedSentence(...) ?? titleOfRow(row)`, and a host calls it the same way for its own frame
  (exported from the package entry, with `sentenceNamingDate`). It lives in `time.ts` because that is the leaf the
  journal already imports, its dates are read as labels without `Date` (time.test's rule 1), and a new file would have
  put the directory flavor over its 510-file margin. The splitter moved there; `counterpart-wake-shape.ts` re-exports
  `firstSentence`, which splits ordinary lines exactly as before.
- **What names a day:** its number beside its month ("16 October", "Oct. 16", "16–18 Oct") or its weekday ("Friday the
  16th", "Fri. the 16th"), its ISO date, or m/d with its year. A bare number or ordinal never does ("3rd floor", "16GB",
  "PR #16", "Lena turns 16 in October", "3/4 cup"); nor does a sentence that states only another year ("Born 12 March
  1990", "In 2025, on 16 October"). Lowercase month and weekday words count except those that are ordinary words (may,
  march, sat, sun, wed, mon, fri, jan, dec, aug, mar). The pick splits on ";" and on line breaks, drops a list's or
  heading's marker, and in its own sentences only keeps "Oct." or "Fri." before a day's number.
- **The line's length:** from the sentence's start to the first clause boundary (a comma, or before "and") after its
  date words, within `DATED_LINE_CHARS` (120); it opens mid-sentence ("…") only when the date words start too late to
  fit. The review saw a section grow from 468 to 2,859 bytes before the cap and the lead rule; it is back to 468.
- **Left as it was:** the shape-off composition prints the whole body on its due-today line. The `still open` door's
  dated list (`Self.comingUpList`) still shows the title or the clipped first line.
- **Followed the same day by the plain reminder's line:** `what` for a plain reminder (`Counterpart.plainDueToday`,
  so the on-time and late beats, and `plainCrossing`) is `datedSentence(body, eventDate, title, { recurring })`, else
  the title or first line as before (`counterpart.ts#plainWhat`). The hook's line still clips it at
  `PLAIN_WHAT_MAX_CHARS`; the dated line is already within 120. `test/plain-reminder-dated-sentence.test.ts`.

## Only what someone owes is overdue (2026-11-18)

- **The case:** a plain dated fact ("the rule takes effect Nov 12") read "6 days overdue" through its grace window. About
  half the past-dated rows with no status are real follow-ups whose writer set none, so nothing is hidden: wording and
  rank only, in the shaped wake and its `coming up` door (`counterpart-wake-shape.ts#owedOf`). Derive and the windows
  are unchanged; recall's grace cue is as it was.
- **Owed:** status planned or asked, unresolved or a settles-when, `remind: plain`, or a repeat. Owed past items read
  and count as before. The rest read `- Was MM-DD · title` after them in the same `OVERDUE_SHOWN` slots, count as
  more here, and sit in the door's `passed`. Other folders' overdue count is owed-only too.
- **Left as it was:** the shape-off composition's count words and the `still open` door's `overdue: true` mark.

## A told plain reminder stays in the lookups (2026-11-18, #854)

- **The case:** a told plain reminder past its day leaves the wake's lane (`toldForGood`, 2026-09-29), and the `coming
  up` door and the still-open door's dated list read that lane, so it vanished from them too while still owed.
- **Now:** `horizon()` hands back what it left out as told (`HorizonResult.told`, the ids `excluded.told` already
  counts), `horizonFor` reads them as `toldItems`, and `readCues(..., { includeTold: true })` adds them through the
  same fences. Only the two lookups ask; the wake's lane, cues and counts are unchanged. A told past plain item is owed,
  so overdue.
- **Closing it:** `updates` + `unresolved: false` with no date of its own now spends a plain or repeating reminder as
  `done` does (`counterpart-deposit.ts#carryReminder`): a one-off's date drops, a repeat's open occurrence closes and
  the repeat stays. Before, it carried the date and plain mode over, so the "closed" reminder stayed owed. A quiet dated
  item is not a reminder: its date carries over as before and reads "Was <date>".
- **Follow-ups (2026-11-19, from #854's re-review; reshaped after #855's review):** (1) a close in words carries no
  plan status at a DATED memory: `carryFacts` no longer puts `planned`, `proposed` or `asked` onto a revision that sends
  `unresolved: false` and no date, when the memory it revises held a date (past or ahead, quiet or plain), so a quiet
  dated plan closed that way reads "Was", not overdue (`owedOf` owes `planned` and `asked` before it reads the thread
  flag, and the new row has no flag to read). The reply says `facts.statusNotCarried`. An undated plan keeps its status;
  a sent status wins; a new date sent beside the flag is a moved plan and keeps it. (2) The close reads the sent
  `remind` as well as the prior one: a `remind: "plain"` beside the close at a quiet thread spent nothing before and
  minted an overdue plain reminder; a `remind: "quiet"` beside the close at a plain one spends it too. (3) A one-off
  reminder still AHEAD is spent by the close as #854 shipped it (a kept one turned a "done early" close into a plain line
  on the day and a standing overdue entry), and the reply says it loudly: `reminder.droppedAhead` with the date, and a
  note to resend `eventDate` and its `remind` if it still stands (none beside a `status: "done"`). (4) A repeat's occurrence closed in words asks for its own title, as a
  `done` does, instead of carrying the reminder's. Known, left: a month or range "ahead" is read by its first day; a
  repeat closed in words closes the open occurrence or nothing, whatever its next date. Known follow-up, not in #855: a
  night close (`open-close.ts`) of a quiet dated `planned` or `asked` row writes only the thread flag, and `owedOf` reads
  status first, so the row would stay owed (overdue once past).
- **An open item closed in words drops its plan and its title, dated or not (W1, 2026-12-20):** the 11-19 drop above
  was gated on a dated memory, so an UNDATED open item closed by `updates` + `unresolved: false` with no status took
  the old `asked` / `planned` / `proposed` (`facts.carriedOver: ["status"]`) and the old "… waits on …" title, while an
  explicit `status: "done"` carried neither. Now the drop also applies when the revised memory is an open item
  (`counterpart-deposit.ts#closesInWordsAt`), and the title's close follows the same close, dated or open, when no
  status is sent (`carryTitle` asks for one; before, a quiet dated plan closed in words kept its title). Left
  unset rather than set to `done`: the flag says closed, not how (done, dropped, moot), and the dated path already
  leaves it unset; `owedOf` and the open-item reads (`openItemHeads`, keyed on the flag) owe nothing from a null
  status. Kept: an undated plan that was never open, revised with the flag, keeps both (the fence above); a status
  sent beside the flag wins. Test: `test/close-in-words-status-title.test.ts`.
- **A closed flag outranks a plan status (2026-11-20, that follow-up):** the night's close and the reflection's
  (`dream/reflect.ts`, both its proposed-close and its close by ids) write only `unresolved: false` on the row, in
  place, and leave `planned` / `asked`, so the closed plan stayed overdue in Coming up and the `coming up` door while
  Still open had let it go. `owedOf` now reads the flag first: `false` (written only by a close; `mint` writes only
  `true`) owes nothing from the status, and the item reads "Was <date>"; a reopen sets the flag back and it is owed
  again. Fixed in the one rule, not in the writes, so a reopen restores nothing extra. A repeat still owes, and so
  does a plain reminder: known, left, a night- or reflection-closed `remind: "plain"` row stays overdue (the author's
  close spends a plain reminder, `carryReminder`; those closes do not). Test: `test/night-close-owed.test.ts`.

## WK1: what's ahead, said as ahead (2026-12-03)

- **An open window (the shaped wake only).** A range was "Due today (11-15–12-31)" on each of its days, read as urgent
  six weeks early. A range not yet at its last day (plain or quiet: the live one was a plain reminder, and a range is
  never `plainDue`) now reads `- Due by MM-DD (window open)` when someone owes it, and `- Through MM-DD` when nobody
  does (a trip, an event). It sits among the later dates by its last day, under their cap and after the overdue, and
  when hidden it counts as more here, not as more due today. On its last day it reads `Due today (first–last)` as
  before. The shape-off composition and the doors are unchanged (the `coming up` door still files a mid-window range
  under today). Human-memory check: a deadline weeks out is held as "by then", not felt as today's, and urgency rises
  as it nears.
- **"Was" lines rank last, one at most.** The live case: "Was 11-26 · Dated claim 1 hit, 10-27 …" led Coming up. Its
  row was a `fact` with no status, no thread flag and `remind: quiet`, dated by the day the claim was to be checked
  (`occurredOn` a month earlier). The 2026-11-18 rule reads it as owed by nobody, and with nothing overdue the passed
  lines took the overdue slots first. No status rule (done, `unresolved: false`, a closing memory) would reach it, and
  11-18's "nothing is hidden" stands (Mike's go; about half such rows are real follow-ups written with no status).
  So only the rank changes: a "Was" line comes after the later dates, one at most (`SHAPE.PASSED_SHOWN`), and the rest
  are counted "N passed". A first review round hid them altogether; the fix round put them back.
- Tests: `test/wake-wk1-feedback.test.ts` (the hook and claude.ai's wake tool), `test/range-coming-up.test.ts`,
  `test/wake-shape.test.ts`.

## Moved this once: one occurrence of a repeat moves, the repeat stays (2026-12-04)

Backlog item (coordinator 12-04): `remember {updates: <id>, eventDate: <new day>}` at a `recurring`
reminder, meant for this one time, moved the whole series. Root cause: `carryReminder` treats every
revision of a date alike: the sent date wins, `recurring` is inherited from the memory revised, and
`moveReminder` clears the old row's date, so the repeat re-anchored on the new day and every later
occurrence shifted. That series move was documented (§15 "a revision that moves the anchor ... starts
fresh, like a reschedule"; the `remember` claim in `tools.ts`), so it stays reachable.

- **The rule:** a new DAY, no `recurring` sent, no `done`, at a memory whose reminder repeats: one
  occurrence. The same per-occurrence treatment as a `done` (§21): `carryReminder` returns
  `from: null` and an `occurrence` with `movedTo`, so nothing is carried or moved and the declared
  revision does not run (no settle, no fade, no core pressure). The written memory is a ONE-OFF on the
  new day, its `remind` the reminder's unless sent, its title carried (a move does not close the
  title, unlike a done). The reminder's anchor, repeat and standing are untouched.
- **Which occurrence (`Prospective#movedOccurrence`, fix round of #949):** the occurrence of the
  series nearest the new day, on a tie the earlier, walking from the one open that day (or, none
  open, the next one) so a time already gone by is never moved. "This week's is Thursday" said on
  Monday moves Tuesday's; "the Nov 3 one moves to Nov 4" said in October moves Nov 3 (the first cut
  picked only between this one and the next, and closed Oct 20); December's 5th moved to the 8th
  leaves November's.
- **A day on the rule is not a move (fix round):** the anchor resent, or the next occurrence's own
  date, with new words, wrote a one-off (one dated in the past, for the anchor) and left the reminder
  unrevised. Now any day the series comes round on takes the ordinary carry: the words revise, the
  date and repeat carry, every occurrence as before.
- **The one-off stays tied to its repeat (fix round):** the one-off carries `meta.occurrenceOf`
  (`{reminder, occurrence}`, `OCCURRENCE_OF_META`; no schema bump, read by `Store#occurrenceMoves`,
  followed through the reminder's `reminderFrom` lineage by `oneOffsOf`). The coordinator's sketch
  stored `by` on the moved window; the prospective row has no column for it and the event that
  carries `by` is not durable, so the link lives on the one-off instead. What reads it:
  - a second move of the same occurrence at the reminder's id spends the earlier one-off (its date
    cleared, `reminderSpentBy` the new one) and answers "Moved this occurrence again";
  - a `done` at the reminder's id closes the one-off for the occurrence it closed, or one whose own
    day is open that day (done on the moved day), and lists it (`alsoClosed`);
  - a series moved (`recurring` sent), ended (`"none"`), or redated off its rule takes the one-offs
    still ahead with it, through the chain close the carry already runs.
- **Back to its own day (fix round 2):** moved Tue → Thu, then the Tuesday sent at the reminder
  ("never mind, stays Tuesday") took the revision path and left Tuesday closed and Thursday firing,
  while the reply said next: Tuesday. Now a day on the rule that a live one-off stands in for
  reopens that occurrence (`Prospective#reopenOccurrence`, the window armed again on the memory it
  was closed on, which the new holder's lineage reads) and retires the one-off through the chain
  close. The reply carries `reopened` and `alsoClosed` and says so.
- **A done time is never reopened (fix round 3):** done → move → back reopened a done Tuesday,
  because the move after the done still tagged its one-off. Now `carryReminder` tags a one-off with
  `occurrenceOf` only when its occurrence is still open, or a tagged one-off already stands in for
  it (a second move); a move of a time closed any other way gets an untagged one-off, which nothing
  later retires or reopens through the reminder (it is its own one-off date). Test: done → move →
  back, Tuesday stays silent.
- **The one-off edited by its own id (fix round 2):** its revision minted a successor without the
  tie, so a later "none" or series move left it firing. `carryReminder` now carries
  `occurrenceOf` onto a revision of a one-off that keeps its date (once).
- **The dashboard's waiting list** (`mechanism-panel.ts#prospectivePicture`) skips a repeat's
  occurrence whose window is closed and waits for the next one; the one-off is listed on its own day.
- **The close (`closeMovedOccurrence`):** that occurrence's window is referenced, `why: moved` (and
  `to`), the same suppressed state a done writes, so the old day is silent in every lane. When the
  occurrence had reached nobody, the move counts as its delivery (`creditOccurrence`, `via: moved`),
  as a done does: the repeat is attended to, and a yearly date moved once should not lose a year's use.
- **The series path:** restate `recurring` with the new date (`recurring: "weekly"` beside
  `eventDate`). That is the pre-existing carry: re-anchored, old date cleared. The answer to a move
  says how (`server-args.ts#movedEcho`), and `recurring`'s property words say it in one line.
- **Left as it was:** a month or a range sent at a repeat (the repeat drops, `recurringDropped`), a
  `done` with a date (carried, as before), `eventDate: "none"` and `recurring: "none"` (end the
  repeat). A month sent at a repeat ("the party is sometime in November this year") is arguably a
  one-time move too; not changed here.
- **Human-memory check:** people hold "every Tuesday" and "this week it's Thursday" as two things:
  the habit stays, the exception is remembered once and does not rewrite the habit. Only an explicit
  "from now on" moves the habit.
- **A window referenced before it opens** is new for this module (a done only ever closed an open one).
  Checked through the readers that list a repeat's next occurrence: `plainDue`, `horizon` and the
  `coming up` door all skip it, and list the one-off in its place (the monthly test).
- The answer to every move names the written memory's id as the address for that one time
  (`movedEcho`), and every branch says how to move the series instead.
- **Named, not fixed:** a `done` WITH a new day still re-anchors the series, as before. If the written
  memory loses its date (`ownPlumbingOf`), nothing is closed (`closeOccurrenceFor` checks the date
  landed).
- **What it costs:** a model that means "moved to Wednesdays from now on" and sends only the date gets
  a one-time move. The reply names the date moved and how to move every one; nothing is lost (the
  reminder is intact), and a second write moves the series.
- Tests: `test/reminder-moved-this-once.test.ts` (remember and session_end, weekly and monthly, the
  series path, a done, `"none"`, a one-off reschedule; fix round: the anchor and the next date
  resent, moves weeks ahead weekly and monthly, a double move, the series advice, `"none"` and a done
  after a move, the dashboard's waiting list; fix round 2: moved back to its own day, the one-off
  edited by its own id then "none" at the reminder). `test/none-ended-after-move.test.ts`'s
  fixture now restates `recurring` for its series move.

## 2026-12-06 — `unconfirmedOf` and `meta.remindQuieted` (P8 lane H)

- `unconfirmedOf(row)`: a quiet dated row whose `said_by` is `inferred`, or whose meta carries
  `remindQuieted: true` (minted when `counterpart-deposit.ts#speakerQuiets` stored a sent plain quiet).
  Read by the shaped wake's Coming up and Still open for the ` · unconfirmed` label, nothing else.
- Carried by a revision (review of #960, `counterpart-deposit.ts#carriedQuietMark`): a dated
  revision that stays quiet and isn't said by the owner gets the mark when the row it revises has it
  or was said `inferred`. Only the owner clears it (the coordinator's call): a text-only edit keeps
  it, and so does a `saidBy: "self"` edit, since the assistant re-asserting its own inference isn't a
  confirmation. A revision that SENDS `remind: "plain"` from anyone but the owner is stored quiet
  and marked too (`speakerQuiets`, review of #963; no demotion, since the prior was quiet); a fresh
  `self` check with nothing revised stays plain, as lane W set. An owner's revision, plain or quiet,
  writes a head without it.

## 2026-12-07 — the date follows the thread (TH1)

- Found by the #964 combination review (UR1 x P8 W/H). An undated open item x, revised with
  `updates: x` and an inferred date, gave y dated, quiet and marked; x got `threadMovedTo: y` but no
  `reminderMovedTo` (it never had a date). A later write naming x reached the thread on y but read x
  as undated: an owner's confirm left y dated and "unconfirmed" beside the new row, a self re-date
  minted a second dated row, and a done closed y's thread but kept its date.
- `counterpart-deposit.ts#reminderHolder` now goes on, at a hop with no date and no
  `reminderMovedTo`, to the thread's OPEN head (`threadHeadOf`, UR1's rule; the coordinator's call
  on the review of #967): once y is answered, a later date naming x is a different question and the
  answer keeps its date. Its other readers (the update guard, both doors' `noneEndsOf`) agree with
  the carry, so a done naming x of a repeating y closes one occurrence, as a done naming y does.
- When the date moves, y steps back as any remnant does: it is settled under the new row
  (`settleMovedReminder`, source `reminder-moved`), its thread already carried on by `closeThread`.
- `how: open` keeps its promise that both rows stay live and nothing is lost: it doesn't follow
  `threadMovedTo` (`followThread` false), and `reconsolidation.ts#settleMovedReminder` never settles
  a remnant whose thread is still open on it. The second closes the same hole in a chain dated from
  the start (x dated, y took date and thread, a `how: open` re-date naming x settled y away).
- H2's prior read (`carriedQuietMark`, `speakerQuiets`) starts where the thread lives
  (`openThreadOf`) when no date was carried.
- The update guard (`closesOrRedates`) reads a named id's moved-on open thread only for a write
  that closes it (`unresolved: false` sent, `status: done`, `eventDate: none`) or sends a date: an
  unrelated text-only change naming x is held, as before.
- A done keeps "unconfirmed" (the brief's nit, reversed on the review of #967): the done is the
  action, a restated guessed date is still a guess. What TH1 guarantees is that a done naming x
  DROPS the date, so nothing done lingers in Coming up from that path.
- Tests: `test/th1-date-follows-thread.test.ts` (both doors: owner confirm, self re-date, done, a
  done restating a guessed date, `how: open` split and dated from the start; an answered thread,
  `eventDate: "none"`, two hops, the guard on a done with a held control and on a text-only change).

## 2026-12-11 — an open write carries no date; another day named is not inherited (DB4)

- From the OM22 review §4b. TH1's promise above ("`how: open` keeps both rows live and nothing is
  lost") held for the reach through a thread, not for the memory an open write names directly:
  `carryReminder` still carried its date and `moveReminder` cleared it, so a denial ("I never took
  that course") held the course's start date (10 of 83 open writes on the OM-19 stores; 1 of 23 on
  the 12-10 live copy). Now an open write carries no date onto itself and the disputed memory keeps
  its own; its own `eventDate`, if sent, stands. An open write that explicitly ENDS the date still
  does, as on master (review of #991): a `done` or a close in words spends it, `eventDate: "none"`
  clears it. A quiet item closed in words by an open write keeps its date (it was never spent).
- A revision with no `eventDate` whose words name a day ahead outside the date it would inherit is
  left undated; the old date goes to its version as on any move; the reply says `notCarried` (and
  `notCarriedRemind`) and gives the `dateHint` (`date-hint.ts#namedOtherDays`), which asks for
  `remind: plain` again when the old one was plain. Not a close: the title and the thread carry.
  One-offs only. Kept: a day the old words already name (a prep day restated), and the old day
  restated in the new words ("still Dec 20", a quoted or set-aside day beside it), except "from <old>
  to <new>", which is a move.
- The same rule at a settle (`reconsolidation.ts#namedOtherOf`), for a session or the owner only: the
  date leaves the memory settled over (`reminderMovedTo` the holder), the holder stays undated, the
  note names the day; undo puts it back. A dream, reflection or detector is refused
  (`named-other-day`), as for `pending-date`, so no date goes silently.
- The mode is kept, undated (review of #991): the memory left undated (a revision's new row, a settle's
  holder) holds `meta.notCarriedRemind`, and dating it later with no `remind` sent takes that mode
  back, so a plain reminder stays plain when the hint is followed without the field.
- Known limits: words naming only another day, the old one not restated ("Dentist confirmed. Prep:
  stop coffee from Dec 18." at a Dec 20 reminder), still lose the date (the hint names the day).
  "rescheduled from 03-20; new date unknown" (11q10) names only the old day. Dates already
  moved in live stores are not restored.

## 2026-12-22: `ahead`, a read past the lead window

- "Coming up" on hosted looks weeks out (`CounterpartOptions.comingUpAhead`). `ahead({at, limit})` lists the nearest `limit`
  the horizon doesn't hold yet, and says when there are more: a pending day or range, a month that isn't over, a
  repeat's next open occurrence. It offers nothing and writes nothing, and `LEAD_DAYS` is untouched, so what fires and
  what is held from fading are as they were.
